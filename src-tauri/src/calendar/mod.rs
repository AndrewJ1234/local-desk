//! Calendar + Reminders core: types, store trait, checked commands. Privacy-critical:
//! no network; the real store (EventKit) lives behind `CalendarStore`.
pub mod commands;
pub mod eventkit;

pub use commands::Calendar;

use serde::{Deserialize, Serialize};

const ACCESS_OFF: &str = "Calendar access is off";

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Access {
    NotDetermined,
    Granted,
    Denied,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct CalEvent {
    pub id: String,
    pub title: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub all_day: bool,
    pub calendar_id: String,
    pub calendar: String,
    pub notes: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct CalReminder {
    pub id: String,
    pub title: String,
    pub due_ms: Option<i64>,
    pub due_has_time: bool,
    pub completed: bool,
    pub list_id: String,
    pub list: String,
    pub notes: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct CalSource {
    pub id: String,
    pub title: String,
    pub writable: bool,
    pub is_default: bool,
    /// "event" | "reminder"
    pub kind: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct DayView {
    pub events: Vec<CalEvent>,
    pub reminders: Vec<CalReminder>,
}

pub trait CalendarStore: Send + Sync {
    fn access(&self) -> Access;
    fn events(&self, start_ms: i64, end_ms: i64) -> Result<Vec<CalEvent>, String>;
    /// Incomplete reminders due before `end_ms`, or undated in the default list.
    fn reminders_due_before(&self, end_ms: i64) -> Result<Vec<CalReminder>, String>;
    fn sources(&self) -> Result<Vec<CalSource>, String>;
    fn save_event(&self, e: &CalEvent) -> Result<CalEvent, String>;
    fn delete_event(&self, id: &str) -> Result<(), String>;
    fn save_reminder(&self, r: &CalReminder) -> Result<CalReminder, String>;
    fn delete_reminder(&self, id: &str) -> Result<(), String>;
    fn set_done(&self, id: &str, done: bool) -> Result<(), String>;
    /// A new Reminders list, in the same account as the default list.
    fn create_list(&self, title: &str) -> Result<CalSource, String>;
    /// The given ids whose reminders are completed. Unknown ids are skipped.
    fn done_ids(&self, ids: &[String]) -> Result<Vec<String>, String>;
}

pub(crate) fn require_access(s: &dyn CalendarStore) -> Result<(), String> {
    match s.access() {
        Access::Granted => Ok(()),
        _ => Err(ACCESS_OFF.into()),
    }
}

fn clean_title(t: &str) -> Result<String, String> {
    let t = t.trim();
    if t.is_empty() {
        return Err("Add a title".into());
    }
    Ok(t.to_string())
}

pub fn day_view(s: &dyn CalendarStore, start_ms: i64, end_ms: i64) -> Result<DayView, String> {
    require_access(s)?;
    let mut events = s.events(start_ms, end_ms)?;
    events.sort_by_key(|e| (!e.all_day, e.start_ms));
    let reminders = s.reminders_due_before(end_ms)?;
    Ok(DayView { events, reminders })
}

pub fn save_event_checked(s: &dyn CalendarStore, e: &CalEvent) -> Result<CalEvent, String> {
    require_access(s)?;
    let title = clean_title(&e.title)?;
    if e.end_ms < e.start_ms {
        return Err("End is before start".into());
    }
    if s.sources()?
        .iter()
        .any(|c| c.id == e.calendar_id && !c.writable)
    {
        return Err("That calendar is read-only".into());
    }
    s.save_event(&CalEvent { title, ..e.clone() })
}

pub fn save_reminder_checked(
    s: &dyn CalendarStore,
    r: &CalReminder,
) -> Result<CalReminder, String> {
    require_access(s)?;
    let title = clean_title(&r.title)?;
    if s.sources()?
        .iter()
        .any(|c| c.kind == "reminder" && c.id == r.list_id && !c.writable)
    {
        return Err("That list is read-only".into());
    }
    s.save_reminder(&CalReminder { title, ..r.clone() })
}

pub fn create_list_checked(s: &dyn CalendarStore, title: &str) -> Result<CalSource, String> {
    require_access(s)?;
    s.create_list(&clean_title(title)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct FakeStore {
        access: Access,
        events: Mutex<Vec<CalEvent>>,
        sources: Vec<CalSource>,
    }

    impl FakeStore {
        fn new(access: Access) -> Self {
            Self {
                access,
                events: Mutex::new(vec![]),
                sources: vec![],
            }
        }
    }

    impl CalendarStore for FakeStore {
        fn access(&self) -> Access {
            self.access
        }
        fn events(&self, _: i64, _: i64) -> Result<Vec<CalEvent>, String> {
            Ok(self.events.lock().unwrap().clone())
        }
        fn reminders_due_before(&self, _: i64) -> Result<Vec<CalReminder>, String> {
            Ok(vec![])
        }
        fn sources(&self) -> Result<Vec<CalSource>, String> {
            Ok(self.sources.clone())
        }
        fn save_event(&self, e: &CalEvent) -> Result<CalEvent, String> {
            self.events.lock().unwrap().push(e.clone());
            Ok(e.clone())
        }
        fn delete_event(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
        fn save_reminder(&self, r: &CalReminder) -> Result<CalReminder, String> {
            Ok(r.clone())
        }
        fn delete_reminder(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
        fn set_done(&self, _: &str, _: bool) -> Result<(), String> {
            Ok(())
        }
        fn done_ids(&self, _: &[String]) -> Result<Vec<String>, String> {
            Ok(vec![])
        }
        fn create_list(&self, title: &str) -> Result<CalSource, String> {
            Ok(CalSource {
                id: "new".into(),
                title: title.into(),
                writable: true,
                is_default: false,
                kind: "reminder".into(),
            })
        }
    }

    fn ev(title: &str, start_ms: i64, all_day: bool) -> CalEvent {
        CalEvent {
            id: title.into(),
            title: title.into(),
            start_ms,
            end_ms: start_ms + 1,
            all_day,
            calendar_id: "c1".into(),
            calendar: "Home".into(),
            notes: String::new(),
        }
    }

    fn rem(title: &str) -> CalReminder {
        CalReminder {
            id: "r1".into(),
            title: title.into(),
            due_ms: None,
            due_has_time: false,
            completed: false,
            list_id: "l1".into(),
            list: "Reminders".into(),
            notes: String::new(),
        }
    }

    #[test]
    fn day_view_sorts_all_day_first_then_start() {
        let s = FakeStore::new(Access::Granted);
        *s.events.lock().unwrap() = vec![
            ev("1pm", 13 * 3_600_000, false),
            ev("allday", 0, true),
            ev("930", 9 * 3_600_000 + 1_800_000, false),
        ];
        let titles: Vec<_> = day_view(&s, 0, 86_400_000)
            .unwrap()
            .events
            .into_iter()
            .map(|e| e.title)
            .collect();
        assert_eq!(titles, ["allday", "930", "1pm"]);
    }

    #[test]
    fn day_view_denied_access_errors() {
        let s = FakeStore::new(Access::Denied);
        assert_eq!(day_view(&s, 0, 1).unwrap_err(), "Calendar access is off");
    }

    #[test]
    fn save_event_rejects_empty_title() {
        let s = FakeStore::new(Access::Granted);
        assert_eq!(
            save_event_checked(&s, &ev("  ", 0, false)).unwrap_err(),
            "Add a title"
        );
    }

    #[test]
    fn save_event_rejects_end_before_start() {
        let s = FakeStore::new(Access::Granted);
        let mut e = ev("x", 100, false);
        e.end_ms = 50;
        assert!(save_event_checked(&s, &e).is_err());
    }

    #[test]
    fn save_event_rejects_read_only_calendar() {
        let mut s = FakeStore::new(Access::Granted);
        s.sources = vec![CalSource {
            id: "c1".into(),
            title: "Holidays".into(),
            writable: false,
            is_default: false,
            kind: "event".into(),
        }];
        assert_eq!(
            save_event_checked(&s, &ev("x", 0, false)).unwrap_err(),
            "That calendar is read-only"
        );
    }

    #[test]
    fn save_reminder_trims_title() {
        let s = FakeStore::new(Access::Granted);
        assert_eq!(
            save_reminder_checked(&s, &rem(" call mom ")).unwrap().title,
            "call mom"
        );
    }

    #[test]
    fn saves_refuse_without_access() {
        for a in [Access::Denied, Access::NotDetermined] {
            let s = FakeStore::new(a);
            assert_eq!(
                save_event_checked(&s, &ev("x", 0, false)).unwrap_err(),
                "Calendar access is off"
            );
            assert_eq!(
                save_reminder_checked(&s, &rem("x")).unwrap_err(),
                "Calendar access is off"
            );
        }
    }

    #[test]
    fn create_list_trims_and_needs_a_name_and_access() {
        let s = FakeStore::new(Access::Granted);
        assert_eq!(
            create_list_checked(&s, "  Groceries ").unwrap().title,
            "Groceries"
        );
        assert_eq!(create_list_checked(&s, "  ").unwrap_err(), "Add a title");
        let off = FakeStore::new(Access::Denied);
        assert_eq!(
            create_list_checked(&off, "x").unwrap_err(),
            "Calendar access is off"
        );
    }

    #[test]
    fn save_reminder_rejects_read_only_list() {
        let mut s = FakeStore::new(Access::Granted);
        s.sources = vec![CalSource {
            id: "l1".into(),
            title: "Shared".into(),
            writable: false,
            is_default: false,
            kind: "reminder".into(),
        }];
        assert_eq!(
            save_reminder_checked(&s, &rem("x")).unwrap_err(),
            "That list is read-only"
        );
    }

    #[test]
    fn access_serializes_lowercase() {
        assert_eq!(
            serde_json::to_string(&Access::NotDetermined).unwrap(),
            "\"notdetermined\""
        );
    }
}
