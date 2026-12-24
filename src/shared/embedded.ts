export const EMBEDDED_BOARDS = {
  esp32dev: { label: "ESP32 Dev Module", platform: "espressif32" },
  nucleo_f401re: { label: "STM32 Nucleo-64 F401RE", platform: "ststm32" },
} as const;

export type EmbeddedBoard = keyof typeof EMBEDDED_BOARDS;
export type EmbeddedAction = "build" | "upload" | "monitor" | "ports";

export interface EmbeddedProject {
  configured: boolean;
  empty: boolean;
  cliAvailable: boolean;
  environments: { name: string; board: string }[];
}
