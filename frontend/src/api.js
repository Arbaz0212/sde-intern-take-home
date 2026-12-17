function serviceError(message) {
  return { ok: false, error: { code: 'not_found', message } };
}

async function postJson(path, body) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    return result && typeof result.ok === 'boolean'
      ? result
      : serviceError('The tool service returned an unexpected response.');
  } catch {
    return serviceError('The Alcovia service is unavailable. Try again shortly.');
  }
}

export function callTool(tool, identity, args) {
  return postJson(`/tools/${encodeURIComponent(tool)}`, {
    caller_id: identity.caller_id,
    role: identity.role,
    args,
  });
}

export function resetData() {
  return postJson('/reset', {});
}

export async function getSession() {
  try {
    const response = await fetch('/session');
    const result = await response.json();
    return result && typeof result.ok === 'boolean'
      ? result
      : serviceError('The account service returned an unexpected response.');
  } catch {
    return serviceError('The Alcovia service is unavailable. Try again shortly.');
  }
}