//! "Similar thoughts" without AI: thoughts that share unusual words or tags.
use crate::index::db::{Index, IndexError};
use std::collections::HashMap;

const TOP: usize = 5;
const MIN_SCORE: f64 = 0.15;

/// Rewrites the whole `similar` table.
/// ponytail: full recompute each sync; switch to per-changed-thought updates if a sync of 10k thoughts takes > 1 s.
pub fn recompute(ix: &mut Index) -> Result<(), IndexError> {
    let mut rows: Vec<(i64, String, i64)> = Vec::new();
    {
        let mut st = ix.conn.prepare("SELECT thought, word, n FROM terms")?;
        for r in st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))? {
            rows.push(r?);
        }
    }
    let n_thoughts: i64 = ix
        .conn
        .query_row("SELECT count(*) FROM thoughts", [], |r| r.get(0))?;
    let n = n_thoughts.max(1) as f64;

    let mut df: HashMap<&str, usize> = HashMap::new();
    for (_, w, _) in &rows {
        *df.entry(w.as_str()).or_default() += 1;
    }
    // "Unusual shared words": seen in at least 2 thoughts, but not in more than 1 in 20.
    let max_df = 3.max(n_thoughts as usize / 20);
    let kept = |w: &str| (2..=max_df).contains(&df[w]);

    let mut vectors: HashMap<i64, Vec<(&str, f64)>> = HashMap::new();
    for (id, w, count) in &rows {
        if kept(w) {
            let weight = (1.0 + (*count as f64).ln()) * (1.0 + n / df[w.as_str()] as f64).ln();
            vectors.entry(*id).or_default().push((w.as_str(), weight));
        }
    }
    let mut postings: HashMap<&str, Vec<(i64, f64)>> = HashMap::new();
    for (id, v) in vectors.iter_mut() {
        let norm = v.iter().map(|(_, x)| x * x).sum::<f64>().sqrt();
        for (w, x) in v.iter_mut() {
            *x /= norm;
            postings.entry(w).or_default().push((*id, *x));
        }
    }

    let mut best: HashMap<(i64, i64), (f64, String)> = HashMap::new();
    for (id, v) in &vectors {
        let mut dots: HashMap<i64, f64> = HashMap::new();
        let mut shared: HashMap<i64, Vec<(f64, &str)>> = HashMap::new();
        for (w, x) in v {
            for (other, y) in &postings[w] {
                if other != id {
                    *dots.entry(*other).or_default() += x * y;
                    shared.entry(*other).or_default().push((x * y, w));
                }
            }
        }
        let mut ranked: Vec<(i64, f64)> =
            dots.into_iter().filter(|(_, s)| *s >= MIN_SCORE).collect();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
        for (other, score) in ranked.into_iter().take(TOP) {
            let mut words = shared.remove(&other).unwrap_or_default();
            words.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(b.1)));
            let label = words
                .iter()
                .take(3)
                .map(|(_, w)| *w)
                .collect::<Vec<_>>()
                .join(",");
            best.insert((*id.min(&other), *id.max(&other)), (score, label));
        }
    }

    let tx = ix.conn.transaction()?;
    tx.execute("DELETE FROM similar", [])?;
    {
        let mut ins =
            tx.prepare("INSERT INTO similar(a, b, score, shared) VALUES (?1, ?2, ?3, ?4)")?;
        for ((a, b), (score, label)) in &best {
            ins.execute(rusqlite::params![a, b, score, label])?;
        }
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::index::db::tests::{count, thought};
    use crate::index::thoughts::Kind;

    fn pairs(ix: &Index) -> Vec<(String, String, String)> {
        let mut st = ix
            .conn
            .prepare("SELECT ta.body, tb.body, s.shared FROM similar s JOIN thoughts ta ON ta.id = s.a JOIN thoughts tb ON tb.id = s.b")
            .unwrap();
        st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn rare_shared_words_link() {
        let mut ix = Index::open_in_memory().unwrap();
        ix.replace_file("a.md", 0, &[thought(1, Kind::Note, "lease renewal letter")])
            .unwrap();
        ix.replace_file(
            "b.md",
            0,
            &[thought(1, Kind::Note, "renewal of the lease soon")],
        )
        .unwrap();
        ix.replace_file("c.md", 0, &[thought(1, Kind::Note, "gym walking weather")])
            .unwrap();
        recompute(&mut ix).unwrap();
        let p = pairs(&ix);
        assert_eq!(p.len(), 1);
        assert!(p[0].2.contains("lease"), "shared was {}", p[0].2);
    }

    #[test]
    fn common_words_do_not_link() {
        let mut ix = Index::open_in_memory().unwrap();
        for i in 0..40 {
            ix.replace_file(
                &format!("n{i}.md"),
                0,
                &[thought(1, Kind::Note, &format!("coffee unique{i}"))],
            )
            .unwrap();
        }
        recompute(&mut ix).unwrap();
        assert_eq!(count(&ix, "similar"), 0);
    }

    #[test]
    fn shared_tag_counts() {
        let mut ix = Index::open_in_memory().unwrap();
        ix.replace_file("a.md", 0, &[thought(1, Kind::Note, "tired #energy")])
            .unwrap();
        ix.replace_file("b.md", 0, &[thought(1, Kind::Note, "skipped gym #energy")])
            .unwrap();
        recompute(&mut ix).unwrap();
        let p = pairs(&ix);
        assert_eq!(p.len(), 1);
        assert_eq!(p[0].2, "#energy");
    }

    #[test]
    fn deleted_thought_loses_pairs() {
        let mut ix = Index::open_in_memory().unwrap();
        ix.replace_file("a.md", 0, &[thought(1, Kind::Note, "lease renewal")])
            .unwrap();
        ix.replace_file("b.md", 0, &[thought(1, Kind::Note, "lease renewal")])
            .unwrap();
        recompute(&mut ix).unwrap();
        assert_eq!(count(&ix, "similar"), 1);
        ix.remove_file("b.md").unwrap();
        recompute(&mut ix).unwrap();
        assert_eq!(count(&ix, "similar"), 0);
    }
}
