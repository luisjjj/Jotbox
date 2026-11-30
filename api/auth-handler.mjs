import {
  handleAuthProviders,
  handleGoogleCallback,
  handleGoogleStart,
  handleLogin,
  handleLogout,
  handleMe,
  handleRegister,
  handleUpdateProfile,
} from "../server/api/auth.mjs";
import { guard, HttpError } from "../server/api/http.mjs";

const handlers = {
  register: handleRegister,
  login: handleLogin,
  logout: handleLogout,
  me: handleMe,
  profile: handleUpdateProfile,
  providers: handleAuthProviders,
  google: handleGoogleStart,
  "google/callback": handleGoogleCallback,
};

// One function for the auth routes keeps room for the integration endpoints
// under the Hobby plan's 12-function limit.
export default guard((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  const action = url.searchParams.get("action") || "";
  const handler = handlers[action];
  if (!handler) throw new HttpError(404, "Not found.");
  // Keep next, code, and state. The Google handlers read them from the URL.
  url.searchParams.delete("action");
  const search = url.searchParams.toString();
  req.url = `/api/auth/${action}${search ? `?${search}` : ""}`;
  return handler(req, res);
});
