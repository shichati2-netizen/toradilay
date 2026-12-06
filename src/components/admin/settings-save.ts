"use client";

import { createContext, useContext } from "react";

export type BackgroundSettingsSave = <T>(
  successTitle: string,
  write: () => Promise<T>,
  detail?: (result: T) => string | undefined,
) => Promise<T>;

export const SettingsSaveContext = createContext<BackgroundSettingsSave | null>(null);

export function useBackgroundSettingsSave() {
  const save = useContext(SettingsSaveContext);
  if (!save) throw new Error("Settings save is only available inside the admin panel.");
  return save;
}
