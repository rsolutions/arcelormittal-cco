const BASE = "https://187.127.60.38/api/v1/";
let sessionToken = "";
let expired: (message: string) => void = () => {};

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export const setSessionToken = (token: string) => {
  sessionToken = token;
};
export const onSessionExpired = (callback: (message: string) => void) => {
  expired = callback;
};

export async function apiRequest(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    anonymous?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<unknown> {
  const response = await fetch(new URL(path, BASE), {
    method: options.method ?? "GET",
    headers: {
      ...(options.anonymous ? {} : { Authorization: `Bearer ${sessionToken}` }),
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    signal: options.signal ?? AbortSignal.timeout(12000),
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  }).catch(() => {
    throw new ApiError("Não foi possível conectar ao serviço. Tente novamente.", 503);
  });
  const result = await response.json().catch(() => ({
    error:
      response.status === 429
        ? "Muitas solicitações. Aguarde um instante e tente novamente."
        : "Serviço temporariamente indisponível. Tente novamente.",
  }));
  if (!response.ok) {
    const message =
      typeof result?.error === "string" ? result.error : "Não foi possível concluir a solicitação.";
    if (response.status === 401 && !options.anonymous)
      expired("Sua sessão foi encerrada. Entre novamente.");
    throw new ApiError(message, response.status);
  }
  if (result?.sessionRevoked)
    expired("Sua conta foi atualizada. Entre novamente com os dados atuais.");
  return result;
}
