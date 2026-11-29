//! The order a tour's entries are listed in: by date, and within a day as they
//! were entered unless arranged by hand.
//!
//! The chosen order is kept on the tour, not on the entries, so that arranging
//! rewrites one record and never overwrites an entry edited on another device.
//! It is a list of expense ids, each day's run led by its date, so that an entry
//! since given another date does not carry its old place along.

use std::collections::{HashMap, VecDeque};

use chrono::NaiveDate;

use crate::views::ExpenseView;

/// Heading, and the categories filed under it. Anything else goes under the last.
pub const HEADINGS: [(&str, &[&str]); 6] = [
    (
        "Travelling expenses",
        &["local", "metro", "train", "flight", "bus", "fuel"],
    ),
    ("Food and refreshments", &["food"]),
    ("Stay", &["lodging"]),
    ("Event and tickets", &["event"]),
    ("Event purchases", &["event_purchase"]),
    ("Miscellaneous", &["phone", "shopping", "medical", "other"]),
];

/// As many as one tour record can hold within the size allowed for it.
pub const MAX_ARRANGED: usize = 1000;

pub fn heading_of(category: &str) -> usize {
    HEADINGS
        .iter()
        .position(|(_, categories)| categories.contains(&category))
        .unwrap_or(HEADINGS.len() - 1)
}

/// Where `order` puts each entry: the day it was arranged under (version 0.1.5
/// noted none) and its place.
fn places(order: &[String]) -> HashMap<&str, (Option<&str>, usize)> {
    let mut day = None;
    let mut found = HashMap::new();
    for (at, item) in order.iter().enumerate() {
        if NaiveDate::parse_from_str(item, "%Y-%m-%d").is_ok() {
            day = Some(item.as_str());
        } else {
            found.insert(item.as_str(), (day, at));
        }
    }
    found
}

/// By date, then by place in `order`, then as entered.
fn sorted<'a>(
    entries: impl Iterator<Item = &'a ExpenseView>,
    order: &[String],
) -> Vec<&'a ExpenseView> {
    let places = places(order);
    let place = |e: &ExpenseView| match places.get(e.id.as_str()) {
        Some((day, at)) if day.is_none_or(|d| d == e.data.date) => *at,
        _ => usize::MAX,
    };
    let mut list: Vec<_> = entries.collect();
    list.sort_by(|a, b| (&a.data.date, place(a), &a.id).cmp(&(&b.data.date, place(b), &b.id)));
    list
}

/// One tour's entries, oldest day first. Within a day those named in `order`
/// keep that sequence and any added since follow.
pub fn timeline<'a>(
    entries: impl Iterator<Item = &'a ExpenseView> + Clone,
    order: &[String],
) -> Vec<&'a ExpenseView> {
    let list = sorted(entries.clone(), order);
    // Version 0.1.5 noted no days, and ordered entries only within a heading.
    if order
        .first()
        .is_none_or(|x| NaiveDate::parse_from_str(x, "%Y-%m-%d").is_ok())
    {
        return list;
    }
    // So each heading keeps the places in the day that its entries were entered
    // in, and only changes which of them comes first.
    let key = |e: &'a ExpenseView| (e.data.date.as_str(), heading_of(&e.data.category));
    let mut queues: HashMap<_, VecDeque<_>> = HashMap::new();
    for e in list {
        queues
            .entry(key(e))
            .or_insert_with(VecDeque::new)
            .push_back(e);
    }
    sorted(entries, &[])
        .into_iter()
        .filter_map(|slot| queues.get_mut(&key(slot))?.pop_front())
        .collect()
}

/// One tour's entries under the headings that have any, in the order to list them.
pub fn sections<'a>(
    entries: impl Iterator<Item = &'a ExpenseView> + Clone,
    order: &[String],
) -> Vec<(&'static str, Vec<&'a ExpenseView>)> {
    let mut found: [Vec<&ExpenseView>; HEADINGS.len()] = Default::default();
    for e in timeline(entries, order) {
        found[heading_of(&e.data.category)].push(e);
    }
    HEADINGS
        .iter()
        .zip(found)
        .filter(|(_, list)| !list.is_empty())
        .map(|((name, _), list)| (*name, list))
        .collect()
}

/// What to store for entries arranged as `wanted`. A day left as it was entered
/// is not recorded.
pub fn to_store<'a>(
    entries: impl Iterator<Item = &'a ExpenseView> + Clone,
    wanted: &[String],
) -> Vec<String> {
    let same_day = |a: &&ExpenseView, b: &&ExpenseView| a.data.date == b.data.date;
    let entered = sorted(entries.clone(), &[]);
    let arranged = sorted(entries, wanted);
    entered
        .chunk_by(same_day)
        .zip(arranged.chunk_by(same_day))
        .filter(|(was, now)| !was.iter().map(|e| &e.id).eq(now.iter().map(|e| &e.id)))
        .flat_map(|(_, day)| {
            std::iter::once(day[0].data.date.clone()).chain(day.iter().map(|e| e.id.clone()))
        })
        .collect()
}
