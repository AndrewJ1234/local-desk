//! Microphone capture. Privacy-critical: audio stays in memory only. This module must not
//! touch the file system (checked by `audio_modules_do_not_touch_disk` in tests/privacy_config.rs).

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{Arc, Mutex};

pub const WHISPER_HZ: u32 = 16_000;
pub const MIC_DENIED: &str =
    "Microphone access is off. Turn it on in System Settings → Privacy & Security → Microphone.";

/// Records the default input device, mixed to mono, into memory. Dropping it stops the stream.
/// Not `Send` (CoreAudio stream): create and use it on one thread.
pub struct Recorder {
    _stream: cpal::Stream,
    buf: Arc<Mutex<Vec<f32>>>,
    rate: u32,
}

impl Recorder {
    pub fn start() -> Result<Recorder, String> {
        let device = cpal::default_host()
            .default_input_device()
            .ok_or("No microphone found.")?;
        let cfg = device.default_input_config().map_err(describe)?;
        let channels = cfg.channels() as usize;
        let rate = cfg.sample_rate();
        let buf = Arc::new(Mutex::new(Vec::new()));
        let sink = buf.clone();
        let push = move |mono: &mut dyn Iterator<Item = f32>| {
            if let Ok(mut b) = sink.lock() {
                b.extend(mono);
            }
        };
        let on_err = |e: cpal::Error| eprintln!("microphone stream error: {e}");
        let stream = match cfg.sample_format() {
            cpal::SampleFormat::F32 => {
                let push = push.clone();
                device.build_input_stream::<f32, _, _>(
                    cfg.config(),
                    move |d: &[f32], _: &_| push(&mut d.chunks(channels).map(mix)),
                    on_err,
                    None,
                )
            }
            cpal::SampleFormat::I16 => device.build_input_stream::<i16, _, _>(
                cfg.config(),
                move |d: &[i16], _: &_| {
                    push(&mut d.chunks(channels).map(|c| {
                        c.iter().map(|&s| s as f32 / 32768.0).sum::<f32>() / c.len() as f32
                    }))
                },
                on_err,
                None,
            ),
            f => return Err(format!("Unsupported microphone format {f:?}.")),
        }
        .map_err(describe)?;
        stream.play().map_err(describe)?;
        Ok(Recorder {
            _stream: stream,
            buf,
            rate,
        })
    }

    /// Drains what was recorded so far, as 16 kHz mono.
    pub fn take(&self) -> Vec<f32> {
        let raw = self
            .buf
            .lock()
            .map(|mut b| std::mem::take(&mut *b))
            .unwrap_or_default();
        resample_linear(&raw, self.rate, WHISPER_HZ)
    }
}

fn mix(frame: &[f32]) -> f32 {
    frame.iter().sum::<f32>() / frame.len() as f32
}

fn describe(e: cpal::Error) -> String {
    if e.kind() == cpal::ErrorKind::PermissionDenied {
        MIC_DENIED.to_string()
    } else {
        format!("Microphone error: {e}")
    }
}

/// Linear interpolation. Good enough for speech; Whisper wants 16 kHz mono.
pub fn resample_linear(input: &[f32], from_hz: u32, to_hz: u32) -> Vec<f32> {
    if from_hz == to_hz || input.is_empty() {
        return input.to_vec();
    }
    let n = (input.len() as u64 * to_hz as u64 / from_hz as u64) as usize;
    let step = from_hz as f64 / to_hz as f64;
    (0..n)
        .map(|i| {
            let x = i as f64 * step;
            let j = x as usize;
            let f = (x - j as f64) as f32;
            let a = input[j];
            let b = *input.get(j + 1).unwrap_or(&a);
            a + (b - a) * f
        })
        .collect()
}

pub fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    (samples.iter().map(|s| s * s).sum::<f32>() / samples.len() as f32).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resample_48k_to_16k() {
        let out = resample_linear(&vec![0.25; 4800], 48_000, 16_000);
        assert_eq!(out.len(), 1600);
        assert!(out.iter().all(|s| (s - 0.25).abs() < 1e-6));
        assert_eq!(resample_linear(&[0.1, 0.2], 16_000, 16_000), vec![0.1, 0.2]);
        assert!(resample_linear(&[], 48_000, 16_000).is_empty());
    }

    #[test]
    fn rms_values() {
        assert_eq!(rms(&[]), 0.0);
        assert_eq!(rms(&[0.0; 10]), 0.0);
        assert!((rms(&[0.5, -0.5]) - 0.5).abs() < 1e-6);
    }
}
