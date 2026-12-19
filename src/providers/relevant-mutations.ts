// Track rows and carousel cards do not host the app shell, playback
// controls, page headings or notification containers. They can arrive by
// the hundreds in a single continuation response.
export const BROWSE_ITEMS =
  'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer';

/** Ignore changes in unrelated content, while detecting a newly inserted or
 * removed subtree containing one of the observed controls. */
export function hasRelevantMutation(
  records: readonly MutationRecord[],
  selector: string,
  replacementOnly?: string,
): boolean {
  const subtreeSelector = replacementOnly ? selector + ', ' + replacementOnly : selector;
  for (const record of records) {
    const target = record.target.nodeType === 1
      ? record.target as Element
      : record.target.parentElement;
    if (target?.closest(BROWSE_ITEMS)) continue;
    if (target?.closest(selector)) return true;
    for (const nodes of [record.addedNodes, record.removedNodes]) {
      for (const node of nodes) {
        if (node.nodeType !== 1) continue;
        const element = node as Element;
        if (element.matches(BROWSE_ITEMS)) continue;
        if (element.matches(subtreeSelector) || (element.childElementCount > 0 && element.querySelector(subtreeSelector))) return true;
      }
    }
  }
  return false;
}
