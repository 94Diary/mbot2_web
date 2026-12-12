import { createContext, useContext } from 'react';

// context + hook ของ telemetry · ตัว provider (WebSocket ตัวเดียว) อยู่ที่ TelemetryProvider.jsx
export const TelemetryContext = createContext(null);

export function useTelemetry() {
  const value = useContext(TelemetryContext);
  if (!value) throw new Error('useTelemetry must be used inside <TelemetryProvider>');
  return value;
}

export const SIM_ACTIVE = new Set(['building', 'launching', 'running', 'resetting', 'stopping']);
