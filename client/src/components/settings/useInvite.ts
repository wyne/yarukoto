import { useCallback, useEffect, useState } from 'react';
import { useTasks } from '../../data/TaskContext';
import { ApproveAs, createApi, createPairingApi, joinLink } from '../../data/api';
import { HouseholdAdmin } from './useHouseholdAdmin';

/** How often a sign-in on offer checks whether it has been taken up. */
const INVITE_CHECK_MS = 2000;

export interface Invite {
  /** The finished sign-in, for the new device to claim: a QR to scan, or a code to paste. */
  link: string;
  expiresAt: string;
  /** The device the approval created, which whoever claims the link will sign in as. */
  deviceId: string;
  deviceName: string;
}

/**
 * A sign-in made and approved here on a new device's behalf, so all that device
 * has to do is claim it. This device never polls the pairing: a poll is what
 * claims the token, and it belongs to the new device.
 */
export function useInvite({
  household,
  onArrived,
  onExpired,
}: {
  household: HouseholdAdmin;
  onArrived: (invite: Invite) => void;
  onExpired: () => void;
}) {
  const { state } = useTasks();
  const { api, reload } = household;
  const [invite, setInvite] = useState<Invite | null>(null);

  const create = useCallback(
    async (deviceName: string, how: ApproveAs) => {
      const pairing = await createPairingApi(state.serverUrl).start(deviceName);
      const approved = await api.approvePairing(pairing.code, how);
      setInvite({
        link: joinLink(state.serverUrl, pairing),
        expiresAt: pairing.expiresAt,
        deviceId: approved.device.id,
        deviceName: approved.device.name,
      });
    },
    [api, state.serverUrl]
  );

  const clear = useCallback(() => setInvite(null), []);

  /**
   * Notices the claim. The device the approval created is already in the list
   * and gets a last-seen time on its first request: that is it arriving.
   */
  useEffect(() => {
    if (!invite) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const next = await createApi(state.serverUrl, state.token)
        .household()
        .catch(() => null);
      if (cancelled) return;
      if (next?.devices.some((d) => d.id === invite.deviceId && d.lastSeenAt)) {
        setInvite(null);
        onArrived(invite);
        reload();
        return;
      }
      if (Date.parse(invite.expiresAt) < Date.now()) {
        setInvite(null);
        onExpired();
        return;
      }
      timer = setTimeout(check, INVITE_CHECK_MS);
    };
    timer = setTimeout(check, INVITE_CHECK_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // The callbacks only set state, so a new identity each render is no reason to restart.
  }, [invite, state.serverUrl, state.token, reload]);

  return { invite, create, clear };
}
