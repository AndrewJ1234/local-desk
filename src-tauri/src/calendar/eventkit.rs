//! The real `CalendarStore`: the Mac's own Calendar and Reminders through EventKit. All
//! `unsafe` of the calendar is in this file. Privacy-critical: data stays in EventKit's local
//! store; nothing here touches the network or the data folder.
use super::{Access, CalEvent, CalReminder, CalSource, CalendarStore};
use block2::RcBlock;
use objc2::Message;
use objc2::rc::Retained;
use objc2::runtime::Bool;
use objc2_event_kit::{
    EKAuthorizationStatus, EKCalendar, EKCalendarItem, EKEntityType, EKEvent, EKEventStore,
    EKReminder, EKSpan,
};
use objc2_foundation::{
    NSArray, NSCalendar, NSCalendarUnit, NSDate, NSDateComponentUndefined, NSError, NSString,
};
use std::sync::{Mutex, mpsc};
use std::time::Duration;

/// Longest wait for an EventKit completion handler.
const WAIT: Duration = Duration::from_secs(10);
/// Longest wait for the owner to answer an access prompt (no lock is held meanwhile).
const PROMPT_WAIT: Duration = Duration::from_secs(300);
const NO_ANSWER: &str = "Calendar didn't respond";

/// One `EKEventStore` for the whole app.
struct Ek(Retained<EKEventStore>);
// SAFETY: the store is used while holding the `Mutex` in `EventKitStore`, so no two threads
// touch its data at once; the one exception is `request_access`, which only calls the access
// request methods (they touch no events or reminders). EventKit may be called from any thread.
unsafe impl Send for Ek {}

pub struct EventKitStore(Mutex<Ek>);

impl Default for EventKitStore {
    fn default() -> Self {
        Self::new()
    }
}

impl EventKitStore {
    pub fn new() -> Self {
        // SAFETY: plain init; asks for nothing (access is requested separately).
        Self(Mutex::new(Ek(unsafe { EKEventStore::new() })))
    }

    fn with<T>(&self, f: impl FnOnce(&EKEventStore) -> T) -> T {
        let g = self.0.lock().unwrap_or_else(|e| e.into_inner());
        f(&g.0)
    }

    /// Asks for full access to events, then reminders (system prompts the first time only).
    /// Blocks until both answers are in; run off the main thread.
    pub fn request_access(&self) -> Result<Access, String> {
        if !objc2::available!(macos = 14.0) {
            return Err("Calendar needs macOS 14 or later".into());
        }
        // Waiting for the user must not block other calendar commands: no lock while asking.
        let s = self.with(|s| s.retain());
        for reminders in [false, true] {
            let (tx, rx) = mpsc::channel();
            let done = RcBlock::new(move |_: Bool, _: *mut NSError| {
                let _ = tx.send(());
            });
            // SAFETY: `done` is a valid block; EventKit copies it and calls it once.
            unsafe {
                if reminders {
                    s.requestFullAccessToRemindersWithCompletion(RcBlock::as_ptr(&done))
                } else {
                    s.requestFullAccessToEventsWithCompletion(RcBlock::as_ptr(&done))
                }
            }
            rx.recv_timeout(PROMPT_WAIT)
                .map_err(|_| NO_ANSWER.to_string())?;
        }
        Ok(self.access())
    }

    fn calendar(s: &EKEventStore, id: &str) -> Result<Retained<EKCalendar>, String> {
        // SAFETY: valid string argument; returns nil for unknown ids.
        unsafe { s.calendarWithIdentifier(&NSString::from_str(id)) }
            .ok_or_else(|| "That calendar or list no longer exists".into())
    }

    fn item(s: &EKEventStore, id: &str) -> Option<Retained<EKCalendarItem>> {
        // SAFETY: valid string argument; returns nil for unknown ids.
        unsafe { s.calendarItemWithIdentifier(&NSString::from_str(id)) }
    }

    /// The occurrence an `event_id` names: the event with that identifier starting within a
    /// minute of the id's start (a recurring series has one such occurrence there).
    fn event(s: &EKEventStore, id: &str) -> Result<Retained<EKEvent>, String> {
        let (ident, start_ms) = parse_event_id(id).ok_or("Event not found")?;
        // SAFETY: valid dates; nil calendars = all.
        let found = unsafe {
            let p = s.predicateForEventsWithStartDate_endDate_calendars(
                &date(start_ms - 60_000),
                &date(start_ms + 60_000),
                None,
            );
            s.eventsMatchingPredicate(&p)
        };
        found
            .iter()
            .find(|e| {
                // SAFETY: plain property reads on a valid event.
                let (id, start) = unsafe { (e.eventIdentifier(), e.startDate()) };
                id.is_some_and(|i| i.to_string() == ident)
                    && (ms(&start) - start_ms).abs() <= 60_000
            })
            .ok_or_else(|| "Event not found".into())
    }

    fn reminder(s: &EKEventStore, id: &str) -> Result<Retained<EKReminder>, String> {
        Self::item(s, id)
            .and_then(|i| i.downcast::<EKReminder>().ok())
            .ok_or_else(|| "Reminder not found".into())
    }

    /// Incomplete reminders matching `start..end` (nil = open) in `lists` (nil = all).
    fn fetch_incomplete(
        s: &EKEventStore,
        end: Option<&NSDate>,
        lists: Option<&NSArray<EKCalendar>>,
    ) -> Result<Vec<CalReminder>, String> {
        let (tx, rx) = mpsc::channel();
        let done = RcBlock::new(move |found: *mut NSArray<EKReminder>| {
            // SAFETY: EventKit passes either null or a valid array, alive for this call.
            let list = unsafe { found.as_ref() }
                .map(|a| a.iter().map(|r| to_reminder(&r)).collect())
                .unwrap_or_default();
            let _ = tx.send(list);
        });
        // SAFETY: all arguments are valid; EventKit copies the block and calls it once.
        unsafe {
            let p = s.predicateForIncompleteRemindersWithDueDateStarting_ending_calendars(
                None, end, lists,
            );
            s.fetchRemindersMatchingPredicate_completion(&p, &done);
        }
        rx.recv_timeout(WAIT).map_err(|_| NO_ANSWER.to_string())
    }
}

fn map_status(s: EKAuthorizationStatus) -> Access {
    match s {
        EKAuthorizationStatus::FullAccess => Access::Granted,
        EKAuthorizationStatus::NotDetermined => Access::NotDetermined,
        _ => Access::Denied,
    }
}

/// Granted only when both are; any denial wins over an open question.
fn combine(events: Access, reminders: Access) -> Access {
    match (events, reminders) {
        (Access::Granted, Access::Granted) => Access::Granted,
        (Access::Denied, _) | (_, Access::Denied) => Access::Denied,
        _ => Access::NotDetermined,
    }
}

/// The System Settings privacy pane to open: Reminders when only Reminders is denied, else Calendars.
fn settings_pane_for(events: Access, reminders: Access) -> &'static str {
    if events != Access::Denied && reminders == Access::Denied {
        "Privacy_Reminders"
    } else {
        "Privacy_Calendars"
    }
}

pub fn settings_pane() -> &'static str {
    // SAFETY: class method, no arguments beyond a valid entity type.
    let status = |t| map_status(unsafe { EKEventStore::authorizationStatusForEntityType(t) });
    settings_pane_for(status(EKEntityType::Event), status(EKEntityType::Reminder))
}

fn ms(d: &NSDate) -> i64 {
    (d.timeIntervalSince1970() * 1000.0).round() as i64
}

fn date(ms: i64) -> Retained<NSDate> {
    NSDate::dateWithTimeIntervalSince1970(ms as f64 / 1000.0)
}

fn ns_err(e: Retained<NSError>) -> String {
    e.localizedDescription().to_string()
}

fn opt_text(t: &str) -> Option<Retained<NSString>> {
    (!t.is_empty()).then(|| NSString::from_str(t))
}

/// Occurrence-specific event id: occurrences of a series share `eventIdentifier`, so the
/// occurrence's start (as fetched) is added.
fn event_id(ident: &str, start_ms: i64) -> String {
    format!("{ident}@{start_ms}")
}

fn parse_event_id(id: &str) -> Option<(String, i64)> {
    let (ident, start) = id.rsplit_once('@')?;
    (!ident.is_empty()).then_some(())?;
    Some((ident.to_string(), start.parse().ok()?))
}

fn to_event(e: &EKEvent) -> CalEvent {
    // SAFETY: plain property reads on a valid event.
    unsafe {
        let cal = e.calendar();
        CalEvent {
            id: event_id(
                &e.eventIdentifier()
                    .map(|i| i.to_string())
                    .unwrap_or_default(),
                ms(&e.startDate()),
            ),
            title: e.title().to_string(),
            start_ms: ms(&e.startDate()),
            end_ms: ms(&e.endDate()),
            all_day: e.isAllDay(),
            calendar_id: cal
                .as_ref()
                .map(|c| c.calendarIdentifier().to_string())
                .unwrap_or_default(),
            calendar: cal.map(|c| c.title().to_string()).unwrap_or_default(),
            notes: e.notes().map(|n| n.to_string()).unwrap_or_default(),
        }
    }
}

fn to_reminder(r: &EKReminder) -> CalReminder {
    // SAFETY: plain property reads on a valid reminder.
    unsafe {
        let cal = r.calendar();
        // Date-only due dates have no hour; they resolve to local midnight.
        let due = r.dueDateComponents().map(|c| {
            let at = NSCalendar::currentCalendar().dateFromComponents(&c);
            (at.map(|d| ms(&d)), c.hour() != NSDateComponentUndefined)
        });
        CalReminder {
            id: r.calendarItemIdentifier().to_string(),
            title: r.title().to_string(),
            due_ms: due.as_ref().and_then(|d| d.0),
            due_has_time: due.is_some_and(|d| d.1),
            completed: r.isCompleted(),
            list_id: cal
                .as_ref()
                .map(|c| c.calendarIdentifier().to_string())
                .unwrap_or_default(),
            list: cal.map(|c| c.title().to_string()).unwrap_or_default(),
            notes: r.notes().map(|n| n.to_string()).unwrap_or_default(),
        }
    }
}

impl CalendarStore for EventKitStore {
    fn access(&self) -> Access {
        // SAFETY: class method, no arguments beyond a valid entity type.
        let status = |t| map_status(unsafe { EKEventStore::authorizationStatusForEntityType(t) });
        combine(status(EKEntityType::Event), status(EKEntityType::Reminder))
    }

    fn events(&self, start_ms: i64, end_ms: i64) -> Result<Vec<CalEvent>, String> {
        self.with(|s| {
            // SAFETY: valid dates; nil calendars = all. Recurring events come back per occurrence.
            let found = unsafe {
                let p = s.predicateForEventsWithStartDate_endDate_calendars(
                    &date(start_ms),
                    &date(end_ms),
                    None,
                );
                s.eventsMatchingPredicate(&p)
            };
            Ok(found.iter().map(|e| to_event(&e)).collect())
        })
    }

    fn reminders_due_before(&self, end_ms: i64) -> Result<Vec<CalReminder>, String> {
        self.with(|s| {
            let mut out: Vec<CalReminder> = Self::fetch_incomplete(s, Some(&date(end_ms)), None)?
                .into_iter()
                .filter(|r| r.due_ms.is_some())
                .collect();
            // SAFETY: plain property read.
            if let Some(list) = unsafe { s.defaultCalendarForNewReminders() } {
                let lists = NSArray::from_retained_slice(&[list]);
                out.extend(
                    Self::fetch_incomplete(s, None, Some(&lists))?
                        .into_iter()
                        .filter(|r| r.due_ms.is_none()),
                );
            }
            Ok(out)
        })
    }

    fn sources(&self) -> Result<Vec<CalSource>, String> {
        self.with(|s| {
            let mut out = vec![];
            for (t, kind) in [
                (EKEntityType::Event, "event"),
                (EKEntityType::Reminder, "reminder"),
            ] {
                // SAFETY: plain reads on the store and its calendars.
                unsafe {
                    let default = if kind == "event" {
                        s.defaultCalendarForNewEvents()
                    } else {
                        s.defaultCalendarForNewReminders()
                    }
                    .map(|c| c.calendarIdentifier().to_string());
                    for c in s.calendarsForEntityType(t).iter() {
                        let id = c.calendarIdentifier().to_string();
                        out.push(CalSource {
                            is_default: default.as_deref() == Some(id.as_str()),
                            id,
                            title: c.title().to_string(),
                            writable: c.allowsContentModifications(),
                            kind: kind.into(),
                        });
                    }
                }
            }
            Ok(out)
        })
    }

    fn save_event(&self, e: &CalEvent) -> Result<CalEvent, String> {
        self.with(|s| {
            let ev = if e.id.is_empty() {
                // SAFETY: valid store.
                unsafe { EKEvent::eventWithEventStore(s) }
            } else {
                Self::event(s, &e.id)?
            };
            let cal = if !e.calendar_id.is_empty() {
                Some(Self::calendar(s, &e.calendar_id)?)
            } else if e.id.is_empty() {
                // SAFETY: plain property read.
                Some(unsafe { s.defaultCalendarForNewEvents() }.ok_or("No default calendar")?)
            } else {
                None // editing: keep the event's calendar
            };
            // SAFETY: setters on a valid event with valid arguments; then a normal save.
            unsafe {
                ev.setTitle(Some(&NSString::from_str(&e.title)));
                ev.setStartDate(Some(&date(e.start_ms)));
                ev.setEndDate(Some(&date(e.end_ms)));
                ev.setAllDay(e.all_day);
                ev.setNotes(opt_text(&e.notes).as_deref());
                if let Some(c) = &cal {
                    ev.setCalendar(Some(c));
                }
                s.saveEvent_span_commit_error(&ev, EKSpan::ThisEvent, true)
                    .map_err(ns_err)?;
            }
            Ok(to_event(&ev))
        })
    }

    fn delete_event(&self, id: &str) -> Result<(), String> {
        self.with(|s| {
            let ev = Self::event(s, id)?;
            // SAFETY: valid event from this store.
            unsafe { s.removeEvent_span_commit_error(&ev, EKSpan::ThisEvent, true) }.map_err(ns_err)
        })
    }

    fn save_reminder(&self, r: &CalReminder) -> Result<CalReminder, String> {
        self.with(|s| {
            let rem = if r.id.is_empty() {
                // SAFETY: valid store.
                unsafe { EKReminder::reminderWithEventStore(s) }
            } else {
                Self::reminder(s, &r.id)?
            };
            let list = if !r.list_id.is_empty() {
                Some(Self::calendar(s, &r.list_id)?)
            } else if r.id.is_empty() {
                // SAFETY: plain property read.
                Some(unsafe { s.defaultCalendarForNewReminders() }.ok_or("No default list")?)
            } else {
                None // editing: keep the reminder's list
            };
            let due = r.due_ms.map(|at| {
                let mut units = NSCalendarUnit::Year | NSCalendarUnit::Month | NSCalendarUnit::Day;
                if r.due_has_time {
                    units |= NSCalendarUnit::Hour | NSCalendarUnit::Minute;
                }
                NSCalendar::currentCalendar().components_fromDate(units, &date(at))
            });
            // SAFETY: setters on a valid reminder with valid arguments; then a normal save.
            unsafe {
                rem.setTitle(Some(&NSString::from_str(&r.title)));
                rem.setNotes(opt_text(&r.notes).as_deref());
                rem.setDueDateComponents(due.as_deref());
                rem.setCompleted(r.completed);
                if let Some(l) = &list {
                    rem.setCalendar(Some(l));
                }
                s.saveReminder_commit_error(&rem, true).map_err(ns_err)?;
            }
            Ok(to_reminder(&rem))
        })
    }

    fn create_list(&self, title: &str) -> Result<CalSource, String> {
        self.with(|s| {
            // SAFETY: plain reads and setters on a new calendar of this store.
            unsafe {
                let source = s
                    .defaultCalendarForNewReminders()
                    .and_then(|c| c.source())
                    .ok_or("No default list")?;
                let list = EKCalendar::calendarForEntityType_eventStore(EKEntityType::Reminder, s);
                list.setTitle(&NSString::from_str(title));
                list.setSource(Some(&source));
                s.saveCalendar_commit_error(&list, true).map_err(ns_err)?;
                Ok(CalSource {
                    id: list.calendarIdentifier().to_string(),
                    title: title.into(),
                    writable: true,
                    is_default: false,
                    kind: "reminder".into(),
                })
            }
        })
    }

    fn delete_reminder(&self, id: &str) -> Result<(), String> {
        self.with(|s| {
            let rem = Self::reminder(s, id)?;
            // SAFETY: valid reminder from this store.
            unsafe { s.removeReminder_commit_error(&rem, true) }.map_err(ns_err)
        })
    }

    fn set_done(&self, id: &str, done: bool) -> Result<(), String> {
        self.with(|s| {
            let rem = Self::reminder(s, id)?;
            // SAFETY: valid reminder from this store.
            unsafe {
                rem.setCompleted(done);
                s.saveReminder_commit_error(&rem, true).map_err(ns_err)
            }
        })
    }

    fn done_ids(&self, ids: &[String]) -> Result<Vec<String>, String> {
        self.with(|s| {
            Ok(ids
                .iter()
                .filter(|id| {
                    // SAFETY: plain property read on a valid reminder.
                    Self::reminder(s, id).is_ok_and(|r| unsafe { r.isCompleted() })
                })
                .cloned()
                .collect())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_maps_full_access_only_to_granted() {
        assert_eq!(
            map_status(EKAuthorizationStatus::FullAccess),
            Access::Granted
        );
        assert_eq!(
            map_status(EKAuthorizationStatus::NotDetermined),
            Access::NotDetermined
        );
        for s in [
            EKAuthorizationStatus::Denied,
            EKAuthorizationStatus::Restricted,
            EKAuthorizationStatus::WriteOnly,
        ] {
            assert_eq!(map_status(s), Access::Denied);
        }
    }

    #[test]
    fn combined_access_needs_both() {
        use Access::*;
        assert_eq!(combine(Granted, Granted), Granted);
        assert_eq!(combine(Granted, NotDetermined), NotDetermined);
        assert_eq!(combine(NotDetermined, Denied), Denied);
        assert_eq!(combine(Granted, Denied), Denied);
    }

    #[test]
    fn settings_pane_points_at_the_denied_list() {
        use Access::*;
        assert_eq!(settings_pane_for(Granted, Denied), "Privacy_Reminders");
        assert_eq!(settings_pane_for(NotDetermined, Denied), "Privacy_Reminders");
        assert_eq!(settings_pane_for(Denied, Granted), "Privacy_Calendars");
        assert_eq!(settings_pane_for(Denied, Denied), "Privacy_Calendars");
        assert_eq!(settings_pane_for(Granted, Granted), "Privacy_Calendars");
    }

    #[test]
    fn event_id_round_trips_and_splits_on_last_at() {
        assert_eq!(
            parse_event_id(&event_id("ABC:123", 1_700_000_000_000)),
            Some(("ABC:123".into(), 1_700_000_000_000))
        );
        assert_eq!(
            parse_event_id(&event_id("a@b", -5)),
            Some(("a@b".into(), -5))
        );
        for bad in ["", "noat", "@123", "abc@", "abc@12x"] {
            assert_eq!(parse_event_id(bad), None, "{bad}");
        }
    }

    #[test]
    fn date_round_trips_ms() {
        assert_eq!(ms(&date(1_733_580_000_123)), 1_733_580_000_123);
    }
}
