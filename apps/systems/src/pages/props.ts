/** What a page's body gets; the bars around it come from the tab or the stack it opens in. */
export interface PageProps {
  /** Its website address, with what comes after "?". */
  path: string;
  /** Room to leave at its end, so nothing hides under a bar. */
  bottom: number;
  /** In the tab bar there is no name in the top bar, so the page says it. */
  inTab?: boolean;
}
