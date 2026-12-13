//! Microphone permission: reads it, or asks macOS to show its "allow microphone" prompt.
//! Records nothing and touches no files.

use block2::RcBlock;
use objc2::msg_send;
use objc2::runtime::{AnyClass, Bool};
use objc2_foundation::NSString;
use std::sync::mpsc;
use std::time::Duration;

#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {
    static AVMediaTypeAudio: &'static NSString;
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Mic {
    NotDetermined,
    Granted,
    Denied,
}

/// AVAuthorizationStatus: 0 not determined, 1 restricted, 2 denied, 3 authorized.
fn map_status(raw: isize) -> Mic {
    match raw {
        0 => Mic::NotDetermined,
        3 => Mic::Granted,
        _ => Mic::Denied,
    }
}

fn capture_device() -> &'static AnyClass {
    AnyClass::get(c"AVCaptureDevice").expect("AVFoundation is linked")
}

pub fn status() -> Mic {
    // SAFETY: class method with a valid NSString constant; returns an NSInteger.
    let raw: isize =
        unsafe { msg_send![capture_device(), authorizationStatusForMediaType: AVMediaTypeAudio] };
    map_status(raw)
}

/// Shows the macOS prompt if it was never answered and waits for the answer; otherwise returns
/// the current status at once (macOS shows the prompt only once per app).
pub fn request() -> Mic {
    let now = status();
    if now != Mic::NotDetermined {
        return now;
    }
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |ok: Bool| {
        let _ = tx.send(ok.as_bool());
    });
    // SAFETY: `done` is a valid block; AVFoundation copies it and calls it once, on any thread.
    unsafe {
        let _: () = msg_send![
            capture_device(),
            requestAccessForMediaType: AVMediaTypeAudio,
            completionHandler: &*done
        ];
    }
    match rx.recv_timeout(Duration::from_secs(300)) {
        Ok(true) => Mic::Granted,
        Ok(false) => Mic::Denied,
        Err(_) => Mic::NotDetermined,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_authorized_counts_as_granted() {
        assert_eq!(map_status(0), Mic::NotDetermined);
        assert_eq!(map_status(1), Mic::Denied);
        assert_eq!(map_status(2), Mic::Denied);
        assert_eq!(map_status(3), Mic::Granted);
    }

    #[test]
    fn status_reads_without_prompting() {
        let _ = status();
    }
}
