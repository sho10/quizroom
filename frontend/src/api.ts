export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
	const response = await fetch("/api" + path, {
		method,
		credentials: "same-origin",
		cache: "no-store",
		headers: body === undefined ? undefined : { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	if (response.status === 204) return undefined as T;
	const data = await response.json();
	if (!response.ok) throw new Error(data.error ?? "Request failed.");
	return data as T;
}
