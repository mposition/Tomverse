import { z } from "zod";

/** The typed commands of the Code screen's "computer" controls: the person's switch, and taking or handing back control. */
export const computerCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("state") }).strict(),
  /** `confirmed`: the person read "the agent sees and operates your screen" and agreed; turning on without it is refused. */
  z.object({ type: z.literal("enable"), enabled: z.boolean(), confirmed: z.boolean() }).strict(),
  /** The person takes direct control (the agent stops), or hands it back. */
  z.object({ type: z.enum(["take", "give"]) }).strict(),
]);
export type ComputerCommand = z.infer<typeof computerCommand>;

export type ComputerNotice = "user-input" | "stop-key" | "taken" | "stop-key-unavailable";

export type ComputerState = {
  /** This operating system has an implementation that was checked. Elsewhere the feature says so and does nothing. */
  supported: boolean;
  /** The person's switch (off by default). */
  enabled: boolean;
  /** working: a request of the agent is being done; stopped: the person stopped it, or touched the mouse or keyboard. */
  control: "idle" | "working" | "stopped";
  /** The global key that stops the agent from anywhere, as the person types it; null when it is not registered. */
  stopKey: string | null;
  notice: ComputerNotice | null;
};

export type ComputerResult = { state: ComputerState };
