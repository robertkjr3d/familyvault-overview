/**
 * A blank current value used to be counted as $0, which made the whole amount
 * paid look like a loss. Blank and 0 both mean "not entered yet" here.
 */
export function hasCurrentValue(item: { current_value?: unknown }): boolean {
  return Number(item.current_value) > 0;
}
