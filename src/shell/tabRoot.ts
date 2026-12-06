import { createContext } from "react";

/** The Code project folder of a dock's tabs; undefined outside Code. Own module so panes need not import Shell. */
export const TabRoot = createContext<string | undefined>(undefined);
