import { sshDelegation, type CodeDelegation, type SshDelegation } from "../delegation-contract";
import type { RemoteTarget } from "../../../tomverse-cli/src/remote-target.js";

export function activeSshDelegation(value: unknown, target: RemoteTarget, now = Date.now()): SshDelegation | null {
  const result = sshDelegation.safeParse(value);
  if (!result.success) return null;
  const grant = result.data;
  return grant.destination === target.destination && grant.port === target.port && grant.folder === target.folder &&
    grant.expiresAt > now && grant.expiresAt <= now + 60 * 60 * 1000 ? grant : null;
}

/** A Desktop sign-out or quit removes device grants. They are never restored from a task or project. */
export function createDelegations(onEnded: (grant: CodeDelegation) => void) {
  const grants = new Map<CodeDelegation["kind"], { grant: CodeDelegation; owner: string; timer: ReturnType<typeof setTimeout> }>();
  const revoke = (kind: CodeDelegation["kind"]) => {
    const entry = grants.get(kind);
    if (!entry) return;
    grants.delete(kind);
    clearTimeout(entry.timer);
    onEnded(entry.grant);
  };
  const list = (owner: string) => [...grants.values()]
    .filter((entry) => entry.owner === owner && entry.grant.expiresAt > Date.now()).map(({ grant }) => grant);
  return {
    list,
    set(grant: CodeDelegation, owner: string) {
      revoke(grant.kind);
      const timer = setTimeout(() => revoke(grant.kind), Math.max(0, grant.expiresAt - Date.now()));
      timer.unref?.();
      grants.set(grant.kind, { grant, owner, timer });
    },
    revoke,
    clear() { for (const kind of grants.keys()) revoke(kind); },
    ssh(owner: string, target: RemoteTarget) {
      return activeSshDelegation(list(owner).find((grant) => grant.kind === "ssh"), target);
    },
  };
}
