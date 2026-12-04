//! On-device Whisper transcription. Privacy-critical: audio arrives in memory and only text leaves.
//! This module must not touch the file system except to load the model (checked by a privacy test).

#[derive(Debug, Clone, PartialEq)]
pub struct Seg {
    pub text: String,
    pub end_s: f32,
}

pub const MARGIN_S: f32 = 2.0;
pub const FORCE_S: f32 = 25.0;

/// Returns (stable text, seconds of audio to drop, partial text). A segment is stable when it ends
/// at least `margin_s` before the end of the buffer; once the buffer reaches `force_s`, every
/// segment except the last is stable so the buffer cannot grow without bound.
pub fn split_stable(segs: &[Seg], buf_s: f32, margin_s: f32, force_s: f32) -> (String, f32, String) {
    let n_stable = if buf_s >= force_s {
        segs.len().saturating_sub(1)
    } else {
        segs.iter().take_while(|s| s.end_s <= buf_s - margin_s).count()
    };
    let drop = n_stable.checked_sub(1).map_or(0.0, |i| segs[i].end_s);
    (all_text(&segs[..n_stable]), drop, all_text(&segs[n_stable..]))
}

/// Segment texts joined with single spaces, without blanks and without Whisper's non-speech
/// tags such as `[BLANK_AUDIO]`, `[Music]` or `(wind blowing)`.
pub fn all_text(segs: &[Seg]) -> String {
    let tag = |t: &str| {
        (t.starts_with('[') && t.ends_with(']')) || (t.starts_with('(') && t.ends_with(')'))
    };
    segs.iter()
        .map(|s| s.text.trim())
        .filter(|t| !t.is_empty() && !tag(t))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Whisper model loaded once and reused across sessions.
pub struct Engine {
    ctx: whisper_rs::WhisperContext,
}

impl Engine {
    pub fn new(model: &std::path::Path) -> Result<Engine, String> {
        let path = model.to_str().ok_or("model path is not UTF-8")?;
        let ctx = whisper_rs::WhisperContext::new_with_params(
            path,
            whisper_rs::WhisperContextParameters::default(),
        )
        .map_err(|e| e.to_string())?;
        Ok(Engine { ctx })
    }

    /// Transcribes 16 kHz mono audio. Segment end times are seconds from the start of `pcm16k`.
    pub fn run(&mut self, pcm16k: &[f32]) -> Result<Vec<Seg>, String> {
        let mut state = self.ctx.create_state().map_err(|e| e.to_string())?;
        let mut p = whisper_rs::FullParams::new(whisper_rs::SamplingStrategy::Greedy { best_of: 1 });
        p.set_language(Some("en"));
        p.set_no_context(true);
        p.set_print_special(false);
        p.set_print_progress(false);
        p.set_print_realtime(false);
        p.set_print_timestamps(false);
        state.full(p, pcm16k).map_err(|e| e.to_string())?;
        Ok(state
            .as_iter()
            .map(|seg| Seg {
                text: seg.to_str_lossy().map(|t| t.into_owned()).unwrap_or_default(),
                end_s: seg.end_timestamp() as f32 / 100.0,
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(t: &str, end: f32) -> Seg {
        Seg { text: t.into(), end_s: end }
    }

    #[test]
    fn segments_well_before_the_end_are_stable() {
        let segs = [seg(" Hello there.", 1.0), seg(" How are you?", 3.0), seg(" I am", 4.5)];
        let (stable, drop, partial) = split_stable(&segs, 5.0, MARGIN_S, FORCE_S);
        assert_eq!(stable, "Hello there. How are you?");
        assert_eq!(drop, 3.0);
        assert_eq!(partial, "I am");
    }

    #[test]
    fn nothing_heard() {
        assert_eq!(split_stable(&[], 3.0, MARGIN_S, FORCE_S), (String::new(), 0.0, String::new()));
    }

    #[test]
    fn long_buffer_forces_all_but_the_last() {
        let segs = [seg("a", 24.0), seg("b", 25.5), seg("c", 26.0)];
        let (stable, drop, partial) = split_stable(&segs, 26.0, MARGIN_S, FORCE_S);
        assert_eq!(stable, "a b");
        assert_eq!(drop, 25.5);
        assert_eq!(partial, "c");
    }

    #[test]
    fn non_speech_tags_are_skipped() {
        let segs = [seg(" [BLANK_AUDIO]", 1.0), seg(" (wind blowing)", 1.2), seg(" Hi", 1.5), seg("[Music]", 4.0)];
        assert_eq!(split_stable(&segs, 5.0, MARGIN_S, FORCE_S), ("Hi".into(), 1.5, String::new()));
        assert_eq!(all_text(&segs), "Hi");
    }

    #[test]
    fn blank_segments_are_skipped() {
        let segs = [seg("  ", 1.0), seg("x", 1.5)];
        assert_eq!(split_stable(&segs, 5.0, MARGIN_S, FORCE_S), ("x".into(), 1.5, String::new()));
    }
}
