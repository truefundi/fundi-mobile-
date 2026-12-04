export class FundiApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly payload: unknown,
  ) {
    super(message);
    this.name = "FundiApiError";
  }
}

export type RequestOptions = {
  method?: "GET" | "POST" | "DELETE" | "PATCH" | "PUT";
  body?: unknown | FormData;
  accessToken?: string;
};

export async function fundiApi<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!configuredUrl) {
    throw new Error("Set EXPO_PUBLIC_API_URL to the Fundi API base URL.");
  }

  const baseUrl = configuredUrl.replace(/\/+$/u, "");
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  if (options.body !== undefined && !isFormData) {
    headers["Content-Type"] = "application/json";
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  let response: Response;
  try {
    const requestBody =
      options.body === undefined
        ? undefined
        : isFormData
          ? options.body
          : JSON.stringify(options.body);
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "POST",
      headers,
      ...(requestBody !== undefined ? { body: requestBody as BodyInit } : {}),
    });
  } catch {
    throw new Error(
      "Could not reach the Fundi API. Check the API URL and network connection.",
    );
  }

  const rawBody = await response.text();
  let payload: unknown = null;
  if (rawBody) {
    try {
      payload = JSON.parse(rawBody) as unknown;
    } catch {
      throw new Error("The Fundi API returned an invalid response.");
    }
  }

  if (!response.ok) {
    const message =
      typeof payload === "object" &&
      payload !== null &&
      "message" in payload &&
      (typeof payload.message === "string" ||
        (Array.isArray(payload.message) &&
          payload.message.every((item) => typeof item === "string")))
        ? Array.isArray(payload.message)
          ? payload.message.join(" ")
          : payload.message
        : `The Fundi API request failed (${response.status}).`;
    throw new FundiApiError(message, response.status, payload);
  }

  return payload as T;
}
