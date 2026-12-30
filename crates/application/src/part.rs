/// Cuts the part to return out of a list fetched with one extra item, which is what tells
/// whether there are more. Also returns where to continue from, or `None` at the end.
pub(crate) fn part<T, C>(
    mut items: Vec<T>,
    size: usize,
    cursor: impl Fn(&T) -> C,
) -> (Vec<T>, Option<C>) {
    let more = items.len() > size;
    items.truncate(size);
    let next = items.last().filter(|_| more).map(cursor);
    (items, next)
}
