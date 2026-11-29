export interface Service {
  name: string;
  pid?: number;
  running: boolean;
  /** Called by the service when its child exits or fails to spawn. */
  onExit?: (code: number | null, signal: string | null) => void;
  run(module?: string): boolean;
  kill(signal?: NodeJS.Signals): boolean;
  /** Returns true if the message was delivered to the service. */
  send(msg: any): boolean;
}
