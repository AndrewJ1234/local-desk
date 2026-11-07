//! Markdown reading for the note index: wikilinks, tags and words.
//! The TS twin is `src/notes/links.ts`; both follow the rules in the step 2 plan.

/// Blanks fenced code blocks and inline code spans with spaces. Byte offsets and the
/// number of lines stay the same, so spans found in the result map onto the original.
pub fn strip_code(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut fence: Option<&str> = None;
    for line in text.split_inclusive('\n') {
        let body = line.trim_end_matches('\n');
        let trimmed = body.trim_start();
        let marker = ["```", "~~~"].into_iter().find(|m| trimmed.starts_with(m));
        let in_code = match (fence, marker) {
            (None, Some(m)) => {
                fence = Some(m);
                true
            }
            (Some(f), Some(m)) if f == m => {
                fence = None;
                true
            }
            (Some(_), _) => true,
            (None, None) => false,
        };
        if in_code {
            out.push_str(&blank(body));
        } else {
            out.push_str(&strip_spans(body));
        }
        if line.ends_with('\n') {
            out.push('\n');
        }
    }
    out
}

fn blank(s: &str) -> String {
    " ".repeat(s.len())
}

/// Blanks `code` spans: a run of backticks up to the next run of the same length.
fn strip_spans(line: &str) -> String {
    let bytes = line.as_bytes();
    let mut out = String::with_capacity(line.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] != b'`' {
            let next = line[i..].find('`').map_or(line.len(), |n| i + n);
            out.push_str(&line[i..next]);
            i = next;
            continue;
        }
        let run = line[i..].bytes().take_while(|&b| b == b'`').count();
        let ticks = &line[i..i + run];
        let mut j = i + run;
        let close = loop {
            match line[j..].find(ticks) {
                None => break None,
                Some(n) => {
                    let at = j + n;
                    let len = line[at..].bytes().take_while(|&b| b == b'`').count();
                    if len == run {
                        break Some(at);
                    }
                    j = at + len;
                }
            }
        };
        match close {
            Some(at) => {
                out.push_str(&blank(&line[i..at + run]));
                i = at + run;
            }
            None => {
                out.push_str(ticks);
                i += run;
            }
        }
    }
    out
}

/// `(start, end, target)` for each `[[target]]` / `[[target|shown]]` outside code.
pub(crate) fn link_spans(code_free: &str) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(n) = code_free[i..].find("[[") {
        let start = i + n;
        let inner_start = start + 2;
        let Some(m) = code_free[inner_start..].find("]]") else {
            break;
        };
        let inner = &code_free[inner_start..inner_start + m];
        if inner.contains('[') || inner.contains('\n') {
            i = inner_start;
            continue;
        }
        let target = inner.split('|').next().unwrap_or("").trim();
        let end = inner_start + m + 2;
        if !target.is_empty() {
            out.push((start, end, target.to_lowercase()));
        }
        i = end;
    }
    out
}

fn is_tag_char(c: char) -> bool {
    c.is_alphanumeric() || c == '-' || c == '_' || c == '/'
}

/// `(start, end, tag)` for each `#tag` outside code.
pub(crate) fn tag_spans(code_free: &str) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let mut prev: Option<char> = None;
    let mut iter = code_free.char_indices().peekable();
    while let Some((i, c)) = iter.next() {
        let blocked =
            prev.is_some_and(|p| p.is_alphanumeric() || matches!(p, '_' | '/' | '#' | '&'));
        if c == '#' && !blocked && iter.peek().is_some_and(|&(_, n)| n.is_alphabetic()) {
            let mut end = i + 1;
            while let Some(&(j, n)) = iter.peek() {
                if !is_tag_char(n) {
                    break;
                }
                end = j + n.len_utf8();
                iter.next();
            }
            out.push((i, end, code_free[i + 1..end].to_lowercase()));
            prev = code_free[..end].chars().last();
            continue;
        }
        prev = Some(c);
    }
    out
}

pub fn links(text: &str) -> Vec<String> {
    link_spans(&strip_code(text))
        .into_iter()
        .map(|s| s.2)
        .collect()
}

pub fn tags(text: &str) -> Vec<String> {
    tag_spans(&strip_code(text))
        .into_iter()
        .map(|s| s.2)
        .collect()
}

const STOP: &[&str] = &[
    "the",
    "and",
    "that",
    "with",
    "have",
    "this",
    "from",
    "they",
    "was",
    "for",
    "are",
    "but",
    "not",
    "you",
    "all",
    "can",
    "had",
    "her",
    "his",
    "one",
    "our",
    "out",
    "just",
    "about",
    "what",
    "when",
    "which",
    "would",
    "there",
    "their",
    "will",
    "been",
    "into",
    "more",
    "some",
    "than",
    "then",
    "them",
    "these",
    "very",
    "also",
    "only",
    "over",
    "such",
    "your",
    "its",
    "did",
    "get",
    "got",
    "how",
    "who",
    "why",
    "really",
    "like",
    "think",
    "today",
    "were",
    "she",
    "him",
    "has",
    "any",
    "may",
    "now",
    "off",
    "too",
    "use",
    "way",
    "yes",
    "yet",
    "own",
    "say",
    "said",
    "see",
    "seen",
    "much",
    "many",
    "most",
    "other",
    "after",
    "before",
    "again",
    "could",
    "should",
    "being",
    "because",
    "while",
    "where",
    "here",
    "those",
    "each",
    "both",
    "few",
    "same",
    "still",
    "even",
    "every",
    "something",
    "thing",
    "things",
    "going",
    "know",
    "want",
    "make",
    "made",
    "doing",
    "does",
    "done",
    "dont",
    "didnt",
    "cant",
    "im",
];

fn is_cjk(c: char) -> bool {
    matches!(c, '\u{3040}'..='\u{30FF}' | '\u{3400}'..='\u{9FFF}' | '\u{AC00}'..='\u{D7AF}')
}

pub fn words(text: &str) -> Vec<String> {
    let mut clean = strip_code(text);
    let mut spans = link_spans(&clean);
    spans.extend(tag_spans(&clean));
    for (s, e, _) in spans {
        clean.replace_range(s..e, &" ".repeat(e - s));
    }
    clean
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .filter(|w| {
            (w.chars().count() >= 3 || w.chars().any(is_cjk)) && !STOP.contains(&w.as_str())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_basic_alias_and_code() {
        let t = "see [[Project Review]] and [[a/B|shown]] `[[no]]`\n```\n[[no2]]\n```";
        assert_eq!(links(t), ["project review", "a/b"]);
    }

    #[test]
    fn tags_rules() {
        let t = "#Work #work/meetings x#no ## heading # h #9no &#38; `#code` #energy.";
        assert_eq!(tags(t), ["work", "work/meetings", "energy"]);
    }

    #[test]
    fn heading_is_not_tag() {
        assert!(tags("# Title\n## Sub").is_empty());
    }

    #[test]
    fn words_unicode_and_stopwords() {
        assert_eq!(
            words("The café was Ärger [[Link]] #tag 日本"),
            ["café", "ärger", "日本"]
        );
    }

    #[test]
    fn strip_code_keeps_lines() {
        assert_eq!(strip_code("a\n```\nb\n```\nc").lines().count(), 5);
    }
}
