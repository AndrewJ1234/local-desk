// What the palette sees of the Browser. Module variables only; BrowserView sets them.
export interface Entry {
  kind: "tab" | "page";
  id: number;
  url: string;
  text: string;
}
interface Actions {
  show(tabId: number): void;
  open(url: string): void;
  newPrivate(): void;
}

let entries: Entry[] = [];
let actions: Actions = { show() {}, open() {}, newPrivate() {} };

export const setBrowserEntries = (e: Entry[]): void => {
  entries = e;
};
export const setBrowserActions = (a: Actions): void => {
  actions = a;
};

export const browserStore = {
  entries: (): Entry[] => entries,
  show: (tabId: number): void => actions.show(tabId),
  open: (url: string): void => actions.open(url),
  newPrivate: (): void => actions.newPrivate(),
};
