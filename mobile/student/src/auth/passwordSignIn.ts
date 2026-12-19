import { SignInFailure, type AuthAuthority } from "./authority.ts";
import { classifySignInError } from "./classify.ts";
import { isOrdinarySession } from "./jwt.ts";
import type { SerialMutations } from "./localSignOut.ts";

type PasswordResponse = {
  error: unknown;
  data: { session: { access_token: string; user: { id: string } } | null };
};

export function passwordSignIn(
  mutate: SerialMutations,
  authenticate: (credentials: { phone: string; password: string }) => Promise<PasswordResponse>,
  clearStored: () => Promise<boolean>,
): AuthAuthority["signIn"] {
  return (phone, password) => {
    return mutate(async () => {
      let response;
      try {
        response = await authenticate({ phone, password });
      } catch (error) {
        throw new SignInFailure(classifySignInError(error));
      }
      if (response.error) throw new SignInFailure(classifySignInError(response.error));
      const value = response.data.session;
      if (!value) throw new SignInFailure("other");
      if (!isOrdinarySession(value.access_token)) {
        // Never keep a session the server would refuse; it was stored by this call, inside the queue.
        await clearStored();
        throw new SignInFailure("other");
      }
      return { userId: value.user.id };
    });
  };
}
