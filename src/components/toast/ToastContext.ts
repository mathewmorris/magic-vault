import { createContext } from "react";

import { type ToastType } from "./toastState";

export type ShowToastOptions = {
  /** Override how long the toast stays up, in milliseconds. */
  duration?: number;
  /** A button on the toast, like Undo. Pressing it runs onClick and closes the toast. */
  action?: { label: string; onClick: () => void };
};

export type ToastApi = {
  show: (type: ToastType, message: string, options?: ShowToastOptions) => string;
  success: (message: string, options?: ShowToastOptions) => string;
  error: (message: string, options?: ShowToastOptions) => string;
  info: (message: string, options?: ShowToastOptions) => string;
  dismiss: (id: string) => void;
};

export const ToastContext = createContext<ToastApi | null>(null);
