// Track rows and carousel cards do not host the app shell, playback
// controls, page headings or notification containers. They can arrive by
// the hundreds in a single continuation response.
export const BROWSE_ITEMS =
  'ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer';

// Whole days are also inserted at once. Shell controls and notification
// hosts live outside shelves, even when a track opens a menu.
export const BROWSE_CONTENT =
  BROWSE_ITEMS + ', ytmusic-shelf-renderer, ytmusic-playlist-shelf-renderer';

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
    if (target?.closest(BROWSE_CONTENT)) continue;
    if (target?.closest(selector)) return true;
    for (const nodes of [record.addedNodes, record.removedNodes]) {
      for (const node of nodes) {
        if (node.nodeType !== 1) continue;
        const element = node as Element;
        if (element.matches(BROWSE_CONTENT)) continue;
        if (element.matches(subtreeSelector) || (element.childElementCount > 0 && element.querySelector(subtreeSelector))) return true;
      }
    }
  }
  return false;
}
