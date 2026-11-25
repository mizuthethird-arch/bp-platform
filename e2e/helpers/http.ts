/** Calls a mock's HTTP API and returns the JSON answer, or throws with the method, url and status. */
export async function callJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init?.method ?? 'GET'} ${url} answered ${response.status}`);
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('json');
  return (text && isJson ? JSON.parse(text) : undefined) as T;
}
