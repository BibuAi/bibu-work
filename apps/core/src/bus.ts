import { EventEmitter } from "node:events";
import type { ThreadEvent, UserEvent } from "@bibu/shared";

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

export const bus = {
  thread(threadId: string, event: ThreadEvent): void {
    emitter.emit(`thread:${threadId}`, event);
  },
  user(userId: string, event: UserEvent): void {
    emitter.emit(`user:${userId}`, event);
  },
  admin(event: UserEvent): void {
    emitter.emit("admin", event);
  },
  onThread(threadId: string, fn: (e: ThreadEvent) => void): () => void {
    emitter.on(`thread:${threadId}`, fn);
    return () => emitter.off(`thread:${threadId}`, fn);
  },
  onUser(userId: string, fn: (e: UserEvent) => void): () => void {
    emitter.on(`user:${userId}`, fn);
    return () => emitter.off(`user:${userId}`, fn);
  },
  onAdmin(fn: (e: UserEvent) => void): () => void {
    emitter.on("admin", fn);
    return () => emitter.off("admin", fn);
  },
};
