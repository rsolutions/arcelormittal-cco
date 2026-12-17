import { Link2, RefreshCw, Settings2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Identification } from "@/lib/cco/telemetry";
import type { SelectedObject, Signal } from "@/lib/cco/types";
import { telemetryService } from "@/services/telemetryService";

const selectClass =
  "w-full rounded border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-primary disabled:opacity-50";
const date = (value: string) => new Date(value).toLocaleString("pt-BR");

export function EquipmentIdentificationDialog({
  signals,
  onSelect,
}: {
  signals: Signal[];
  onSelect: (selection: SelectedObject) => void;
}) {
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<Identification | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [yardId, setYardId] = useState("");
  const [signalLabel, setSignalLabel] = useState("");
  const [equipmentRole, setEquipmentRole] = useState<"PRINCIPAL" | "DESVIO" | "REPETIDORA">(
    "PRINCIPAL",
  );
  const [hasRepeater, setHasRepeater] = useState(false);
  const [repeaterForToken, setRepeaterForToken] = useState<string | null>(null);
  const [principalForToken, setPrincipalForToken] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [removeToken, setRemoveToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCatalog(await telemetryService.identification());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar o cadastro.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const yards = [
    ...new Map(
      catalog?.locations.map((location) => [location.yardId, location.yardName]),
    ).entries(),
  ];
  const yardSignals = catalog?.locations.filter((location) => location.yardId === yardId) ?? [];
  const visibleTokens =
    catalog?.observedTokens.filter((item) =>
      `${item.token} ${item.loraAddress}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const selectedToken = catalog?.observedTokens.find((item) => item.token === token);
  const previous = catalog?.bindings.find((binding) => binding.token === token);
  const occupied = catalog?.bindings.find(
    (binding) =>
      binding.yardId === yardId && binding.signalLabel === signalLabel && binding.token !== token,
  );
  const principals =
    catalog?.bindings.filter(
      (binding) =>
        binding.equipmentRole === "PRINCIPAL" &&
        binding.yardId === yardId &&
        binding.token !== token,
    ) ?? [];
  const linkedRepeater = catalog?.bindings.find((binding) => binding.repeaterForToken === token);

  const chooseToken = (value: string) => {
    setToken(value);
    setMessage(null);
    setError(null);
    const binding = catalog?.bindings.find((item) => item.token === value);
    setYardId(binding?.yardId ?? "");
    setSignalLabel(binding?.signalLabel ?? "");
    const configuration = binding ?? catalog?.observedTokens.find((item) => item.token === value);
    setEquipmentRole(configuration?.equipmentRole ?? "PRINCIPAL");
    setHasRepeater(configuration?.hasRepeater ?? false);
    setRepeaterForToken(configuration?.repeaterForToken ?? null);
    setPrincipalForToken(configuration?.principalForToken ?? null);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="flex min-h-9 items-center gap-2 rounded border border-primary/50 bg-primary/5 px-3 font-mono text-[10px] tracking-wider text-primary hover:bg-primary/10"
        >
          <Settings2 className="h-4 w-4" /> Identificar equipamentos
        </button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%_-_1rem)] flex-col overflow-hidden border-border-strong bg-surface sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="font-mono text-sm uppercase">
            Identificação dos equipamentos
          </DialogTitle>
          <DialogDescription>
            Associe um token recebido à estação/pátio e ao sinaleiro correspondente. As alterações
            atualizam a leitura no mapa.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              {catalog?.bindings.length ?? 0} vínculo(s) · {catalog?.observedTokens.length ?? 0}{" "}
              token(s) recebidos
            </span>
            <button
              type="button"
              disabled={loading || saving}
              onClick={() => void load()}
              className="flex items-center gap-1 rounded border border-border px-3 py-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> Atualizar
              cadastro
            </button>
          </div>
          {error ? (
            <p role="alert" className="rounded border border-danger/40 p-3 text-xs text-danger">
              {error}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="rounded border border-primary/40 p-3 text-xs text-primary">
              {message}
            </p>
          ) : null}
          <div className="grid min-w-0 gap-5 md:grid-cols-2">
            <form
              className="min-w-0 space-y-3 rounded border border-border bg-surface-2 p-4"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!catalog) return;
                setSaving(true);
                setError(null);
                setMessage(null);
                try {
                  const result = await telemetryService.saveBinding({
                    token,
                    yardId,
                    signalLabel,
                    expectedRevision: catalog.revision,
                    equipmentRole,
                    hasRepeater: equipmentRole === "PRINCIPAL" && hasRepeater,
                    repeaterForToken: equipmentRole === "REPETIDORA" ? repeaterForToken : null,
                    principalForToken: equipmentRole === "DESVIO" ? principalForToken : null,
                  });
                  setCatalog(result);
                  setMessage(
                    `Token ${token} vinculado a ${yards.find(([id]) => id === yardId)?.[1]} · ${signalLabel}.`,
                  );
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : "Não foi possível salvar.");
                } finally {
                  setSaving(false);
                }
              }}
            >
              <h3 className="font-mono text-xs font-semibold uppercase">
                Vincular ou substituir equipamento
              </h3>
              <label className="block text-xs text-muted-foreground" htmlFor="token-search">
                Buscar token ou endereço LoRa
              </label>
              <input
                id="token-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className={selectClass}
                placeholder="Ex.: FFFFFFFF ou 101"
              />
              <label className="block text-xs text-muted-foreground" htmlFor="binding-token">
                Token recebido
              </label>
              <select
                id="binding-token"
                required
                value={token}
                onChange={(event) => chooseToken(event.target.value)}
                className={selectClass}
                disabled={loading || saving}
              >
                <option value="">Selecione um token</option>
                {visibleTokens.map((item) => (
                  <option key={item.token} value={item.token}>
                    {item.token} · LoRa {item.loraAddress}
                  </option>
                ))}
                {token && !visibleTokens.some((item) => item.token === token) ? (
                  <option value={token}>{token}</option>
                ) : null}
              </select>
              {selectedToken ? (
                <p className="text-[11px] text-muted-foreground">
                  Último recebimento: {date(selectedToken.receivedAt)}. Um token listado pode
                  pertencer a testes antigos.
                </p>
              ) : null}
              <label className="block text-xs text-muted-foreground" htmlFor="binding-role">
                Função da placa
              </label>
              <select
                id="binding-role"
                className={selectClass}
                value={equipmentRole}
                disabled={loading || saving || !token}
                onChange={(event) => {
                  setEquipmentRole(event.target.value as "PRINCIPAL" | "DESVIO" | "REPETIDORA");
                  setRepeaterForToken(null);
                  setPrincipalForToken(null);
                  setSignalLabel("");
                  setHasRepeater(false);
                }}
              >
                <option value="PRINCIPAL">Principal</option>
                <option value="DESVIO">Desvio</option>
                <option value="REPETIDORA">Repetidora</option>
              </select>
              <label className="block text-xs text-muted-foreground" htmlFor="binding-yard">
                Estação / pátio
              </label>
              <select
                id="binding-yard"
                required
                value={yardId}
                onChange={(event) => {
                  setYardId(event.target.value);
                  setSignalLabel("");
                  setRepeaterForToken(null);
                  setPrincipalForToken(null);
                }}
                className={selectClass}
                disabled={loading || saving || !token}
              >
                <option value="">Selecione a estação/pátio</option>
                {yards.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              {equipmentRole !== "PRINCIPAL" ? (
                <>
                  <label
                    className="block text-xs text-muted-foreground"
                    htmlFor="binding-principal"
                  >
                    Principal de referência
                  </label>
                  <select
                    id="binding-principal"
                    className={selectClass}
                    required
                    value={
                      (equipmentRole === "REPETIDORA" ? repeaterForToken : principalForToken) ?? ""
                    }
                    disabled={loading || saving || !yardId}
                    onChange={(event) => {
                      const principal = principals.find(
                        (item) => item.token === event.target.value,
                      );
                      if (equipmentRole === "REPETIDORA")
                        setRepeaterForToken(principal?.token ?? null);
                      else setPrincipalForToken(principal?.token ?? null);
                      if (signalLabel === principal?.signalLabel) setSignalLabel("");
                    }}
                  >
                    <option value="">Selecione a Principal deste pátio</option>
                    {principals.map((item) => (
                      <option key={item.token} value={item.token}>
                        {item.signalLabel} · {item.token}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground">
                    {equipmentRole === "REPETIDORA"
                      ? "A Repetidora espelha a indicação final da Principal no seu próprio sinaleiro."
                      : "O Desvio segue I8/I9. Seu sinal vermelho força a Principal selecionada para vermelho; I10 não interfere."}
                  </p>
                </>
              ) : null}
              <label className="block text-xs text-muted-foreground" htmlFor="binding-signal">
                Sinaleiro
              </label>
              <select
                id="binding-signal"
                required
                value={signalLabel}
                onChange={(event) => setSignalLabel(event.target.value)}
                className={selectClass}
                disabled={loading || saving || !yardId}
              >
                <option value="">Selecione o sinaleiro</option>
                {yardSignals
                  .filter(
                    (item) =>
                      equipmentRole === "PRINCIPAL" ||
                      item.signalLabel !==
                        principals.find(
                          (parent) =>
                            parent.token ===
                            (equipmentRole === "REPETIDORA" ? repeaterForToken : principalForToken),
                        )?.signalLabel,
                  )
                  .map((item) => (
                    <option key={item.signalLabel} value={item.signalLabel}>
                      {item.signalLabel}
                    </option>
                  ))}
              </select>
              {equipmentRole === "PRINCIPAL" ? (
                <>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      id="binding-has-repeater"
                      type="checkbox"
                      checked={hasRepeater}
                      disabled={loading || saving || !token || !!linkedRepeater}
                      onChange={(event) => setHasRepeater(event.target.checked)}
                    />
                    Possui sinal de repetidora
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    {linkedRepeater
                      ? `Placa repetidora vinculada: ${linkedRepeater.token}. A Principal segue I8/I9 e a Repetidora espelha seu estado final. Sinal vermelho de um Desvio vinculado tem prioridade.`
                      : hasRepeater
                        ? "Com repetidora: segue as Saídas 1 e 2. Sinal vermelho de um Desvio vinculado tem prioridade."
                        : "Sem repetidora: segue I8/I9. Sinal vermelho de um Desvio vinculado tem prioridade."}
                  </p>
                </>
              ) : null}
              {previous ? (
                <p className="text-xs text-muted-foreground">
                  Vínculo atual deste token: {previous.name}.
                </p>
              ) : null}
              {occupied ? (
                <p className="rounded border border-caution/40 p-3 text-xs text-caution">
                  Ao salvar, {token} substituirá {occupied.token} neste sinaleiro. O token anterior
                  ficará sem vínculo
                  {occupied.equipmentRole === "PRINCIPAL"
                    ? ", assim como seus Desvios e Repetidoras vinculados"
                    : ""}
                  .
                </p>
              ) : null}
              <button
                type="submit"
                disabled={saving || loading || !token || !yardId || !signalLabel}
                className="flex items-center gap-2 rounded bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-40"
              >
                <Link2 className="h-4 w-4" /> {saving ? "Salvando…" : "Salvar vínculo"}
              </button>
            </form>
            <section className="min-w-0 space-y-3" aria-label="Vínculos cadastrados">
              <h3 className="font-mono text-xs font-semibold uppercase">Vínculos cadastrados</h3>
              {!catalog?.bindings.length ? (
                <p className="text-xs text-muted-foreground">Nenhum equipamento vinculado.</p>
              ) : null}
              {catalog?.bindings.map((binding) => {
                const signal = signals.find(
                  (item) => item.yardId === binding.yardId && item.label === binding.signalLabel,
                );
                return (
                  <div
                    key={binding.token}
                    className="space-y-2 rounded border border-border bg-surface-2 p-3"
                  >
                    <p className="font-mono text-sm font-bold tracking-widest text-primary">
                      {binding.token}
                    </p>
                    <p className="text-sm">{binding.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {binding.equipmentRole === "REPETIDORA"
                        ? `Repetidora da principal ${binding.repeaterForToken}`
                        : binding.equipmentRole === "DESVIO"
                          ? `Desvio · Principal ${binding.principalForToken ?? "não vinculada"}`
                          : `Principal · ${binding.hasRepeater ? "com repetidora" : "sem repetidora"}`}
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => chooseToken(binding.token)}
                        className="text-primary hover:underline"
                      >
                        Editar vínculo
                      </button>
                      <button
                        type="button"
                        disabled={!signal}
                        onClick={() => {
                          if (signal) {
                            onSelect({ kind: "SINAL", id: signal.id });
                            setOpen(false);
                          }
                        }}
                        className="hover:underline"
                      >
                        Ver no mapa
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setRemoveToken(binding.token)}
                        className="ml-auto flex items-center gap-1 text-muted-foreground hover:text-danger"
                      >
                        <Trash2 className="h-3 w-3" /> Remover vínculo
                      </button>
                    </div>
                    {removeToken === binding.token ? (
                      <div className="space-y-2 border-t border-border pt-2 text-xs">
                        <p>
                          Retirar {binding.token} de {binding.name}? O histórico recebido será
                          mantido.{" "}
                          {binding.equipmentRole === "PRINCIPAL"
                            ? "Os Desvios e as Repetidoras vinculados também serão desvinculados."
                            : ""}
                        </p>
                        <div className="flex gap-3">
                          <button
                            type="button"
                            disabled={saving}
                            className="text-danger"
                            onClick={async () => {
                              if (!catalog) return;
                              setSaving(true);
                              setError(null);
                              try {
                                setCatalog(
                                  await telemetryService.removeBinding(
                                    binding.token,
                                    catalog.revision,
                                  ),
                                );
                                setRemoveToken(null);
                                if (token === binding.token) chooseToken("");
                                setMessage("Vínculo removido. O histórico foi mantido.");
                              } catch (reason) {
                                setError(
                                  reason instanceof Error
                                    ? reason.message
                                    : "Não foi possível remover.",
                                );
                              } finally {
                                setSaving(false);
                              }
                            }}
                          >
                            Confirmar remoção
                          </button>
                          <button type="button" onClick={() => setRemoveToken(null)}>
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Cada placa ocupa um sinaleiro próprio. Desvio e Repetidora referenciam uma Principal
                do mesmo pátio.
              </p>
            </section>
          </div>
          <details className="rounded border border-border px-3 py-2">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Últimas alterações do cadastro
            </summary>
            <ul className="mt-2 space-y-2 text-[11px] text-muted-foreground">
              {!catalog?.audit.length ? <li>Nenhuma alteração registrada neste menu.</li> : null}
              {catalog?.audit.map((item) => (
                <li key={item.id}>
                  {date(item.changedAt)} · {item.actor} ·{" "}
                  {item.action === "ASSIGN" ? "Vinculou" : "Desvinculou"} {item.token}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </DialogContent>
    </Dialog>
  );
}
