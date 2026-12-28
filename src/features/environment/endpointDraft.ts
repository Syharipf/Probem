type EndpointDraft = { url: string; environmentId?: string; endpointId?: string };

const pending = new Map<string, EndpointDraft>();

export function suggestEndpointDraft(projectKey: string | undefined, value: EndpointDraft) {
  if (!projectKey) return false;
  pending.set(projectKey, value);
  return true;
}

export function takeEndpointDraft(projectKey?: string) {
  if (!projectKey) return;
  const value = pending.get(projectKey);
  pending.delete(projectKey);
  return value;
}
