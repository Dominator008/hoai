import { client } from "@passwordless-id/webauthn";

export async function registerPasskey(username: string) {
  const registration = await client.register({
    user: username,
    challenge: crypto.randomUUID(),
    userVerification: "required",
    discoverable: "preferred",
    hints: ["client-device", "hybrid", "security-key"],
  });
  return registration;
}

export async function loginPasskey() {
  const authentication = await client.authenticate({
    allowCredentials: [],
    challenge: crypto.randomUUID(),
    userVerification: "required",
    hints: ["client-device", "hybrid", "security-key"],
  });
  return authentication;
}
