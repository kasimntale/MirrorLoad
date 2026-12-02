export type LifecycleEvent = {
  run: string; elapsedMs: number; event: string; identity: number;
};
export type LifecycleObserver = (event: LifecycleEvent) => void;
