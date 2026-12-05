export function getCallControls(id: string, status: string, isCallee: boolean) {
  const href = `/api/calls/${id}`;
  const changeStatus = (nextStatus: "active" | "declined" | "ended") => ({
    href,
    method: "PATCH",
    contentType: "application/merge-patch+json",
    body: { status: nextStatus },
  });
  if (status === "ringing") {
    return isCallee
      ? { accept: changeStatus("active"), decline: changeStatus("declined") }
      : { end: changeStatus("ended") };
  }
  if (status === "active") return { end: changeStatus("ended") };
  return {};
}
