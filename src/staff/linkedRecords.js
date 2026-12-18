export function prioritizeLinked(items, linked) {
  if (!linked) return items
  const current = items.find(item => item._id === linked._id) ?? linked
  return [current, ...items.filter(item => item._id !== linked._id)]
}
