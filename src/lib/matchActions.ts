import { apiAction } from "./apiActions";

export async function changeMatch(id: string, action: string, token: string, reason?: string) {
  const headers = { Authorization: `Bearer ${token}` };
  const resource = await apiAction("match", { headers }, "", id);
  if (!resource.ok) return resource;
  const data = await resource.json();
  const control = data.actions?.[action];
  if (control?.method !== "PATCH") {
    if (action === "pass" && data.match?.hasMessages) {
      return Response.json({ code: "PASS_HAS_MESSAGES", error: "Open the chat to unmatch." }, { status: 409 });
    }
    return Response.json({ error: "This match action is no longer available." }, { status: 409 });
  }
  return fetch(control.href, {
    method: control.method,
    mode: "same-origin",
    headers: { ...headers, "Content-Type": control.contentType },
    body: JSON.stringify({ ...control.body, ...(reason ? { reason } : {}) }),
  });
}
