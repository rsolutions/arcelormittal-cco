import type { Equipment } from "@/lib/cco/telemetry";
import { equipmentOnline, equipmentSignalState, signalActuation } from "@/lib/cco/telemetry";
import { useTelemetry } from "@/hooks/useTelemetry";

const number = (value: number | undefined) =>
  value === undefined
    ? "—"
    : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 }).format(value);
const date = (value: string | null) =>
  value ? new Date(value).toLocaleString("pt-BR") : "Ainda não recebido";

function Value({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="text-right font-mono text-[11px] tabular-nums">{value}</span>
    </div>
  );
}

function Indication({
  name,
  aspect,
  description,
}: {
  name: string;
  aspect: string;
  description?: string;
}) {
  const color =
    aspect === "AZUL"
      ? "var(--route-blue)"
      : aspect === "VERMELHO"
        ? "var(--signal-red)"
        : "var(--route-gray)";
  return (
    <div className="rounded border border-border bg-surface-2 p-3">
      <p className="tech-label">{name}</p>
      <div className="mt-2 flex items-center gap-2 font-mono text-sm font-bold" style={{ color }}>
        <span className="h-3 w-3 rounded-full" style={{ background: color }} />
        {aspect === "INDEFINIDO" ? "RETORNO INDEFINIDO" : aspect}
      </div>
      {description ? <p className="mt-1 text-[10px] text-muted-foreground">{description}</p> : null}
    </div>
  );
}

export function EquipmentDetails({ device }: { device: Equipment }) {
  const snapshot = useTelemetry();
  const online = equipmentOnline(device, snapshot);
  const data = device.data;
  const actuation = data ? signalActuation(data.outputs) : null;
  const display = equipmentSignalState(device, snapshot);
  const { indication } = display;
  const linkedRepeaters =
    device.equipmentRole === "PRINCIPAL"
      ? snapshot.devices.filter(
          (other) =>
            other.equipmentRole === "REPETIDORA" && other.repeaterForToken === device.token,
        )
      : [];
  const linkedRepeater = linkedRepeaters[0];
  const label =
    device.equipmentRole === "REPETIDORA"
      ? "Repetidora"
      : device.equipmentRole === "DESVIO"
        ? "Desvio"
        : "Principal";
  return (
    <section
      aria-label={`Telemetria do equipamento ${device.token}`}
      className="space-y-3 border-t border-border pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-[11px] font-semibold tracking-widest uppercase">
          {`Controladora · ${label}`}
        </h3>
        <span
          className={`rounded border px-2 py-1 font-mono text-[9px] ${display.online ? "border-primary text-primary" : "border-border text-muted-foreground"}`}
        >
          {device.equipmentRole === "REPETIDORA"
            ? `${display.status} · ESPELHO DA PRINCIPAL`
            : online
              ? "EM COMUNICAÇÃO"
              : snapshot.status === "DISCONNECTED"
                ? "LEITURA NÃO CONECTADA"
                : "SEM ATUALIZAÇÃO RECENTE"}
        </span>
      </div>
      <div className="rounded border border-border bg-surface-2 p-3">
        <p className="tech-label">Token do equipamento</p>
        <p className="mt-1 font-mono text-xl font-bold tracking-[0.2em] text-primary">
          {device.token}
        </p>
        <Value label="Endereço LoRa" value={data ? data.loraAddress : "—"} />
        <Value
          label="Configuração"
          value={
            device.equipmentRole === "REPETIDORA"
              ? `Repetidora de ${device.repeaterForToken}`
              : device.equipmentRole === "DESVIO"
                ? `Desvio da Principal ${device.principalForToken ?? "não vinculada"}`
                : device.hasRepeater
                  ? "Com repetidora"
                  : "Sem repetidora"
          }
        />
        <Value label="Recebido no servidor" value={date(device.receivedAt)} />
        <Value label="Data informada pela placa" value={date(data?.deviceTime ?? null)} />
        {device.equipmentRole === "REPETIDORA" ? (
          <>
            <Value
              label="Comunicação da placa"
              value={online ? "Em comunicação" : "Sem atualização recente"}
            />
            <Value
              label="Sinal espelhado"
              value={
                display.reference
                  ? `${display.reference.signalLabel} · ${display.reference.token}`
                  : "Principal indisponível"
              }
            />
          </>
        ) : null}
      </div>
      {!online && data ? (
        <p
          role="status"
          className="rounded border border-border bg-surface-2 px-3 py-2 text-xs text-muted-foreground"
        >
          {device.equipmentRole === "REPETIDORA"
            ? "Medições locais desatualizadas. A indicação da Repetidora segue a Principal."
            : "Últimos valores recebidos. As indicações abaixo são históricas e não confirmam o estado atual."}
        </p>
      ) : null}
      {device.equipmentRole === "REPETIDORA" ? (
        <Indication
          name="Repetidora · espelho da Principal"
          aspect={display.aspect}
          description={`Referência: ${device.repeaterForToken ?? "não vinculada"}. As entradas e saídas locais não definem a cor.`}
        />
      ) : null}
      {data && actuation ? (
        <>
          {device.equipmentRole !== "REPETIDORA" ? (
            <div className="grid gap-2">
              {indication?.source === "SECONDARY_SIGNAL_RED" ? (
                <Indication
                  name="Principal · bloqueio por Desvio"
                  aspect="VERMELHO"
                  description={`Sinal vermelho no(s) Desvio(s): ${indication.blockers?.join(", ")}. O I10 não define este bloqueio.`}
                />
              ) : indication?.source === "INPUTS_8_9" ? (
                <Indication
                  name={`${label} · I8 / I9${online ? "" : " · último retorno"}`}
                  aspect={indication?.aspect ?? "INDEFINIDO"}
                  description={
                    linkedRepeater
                      ? "Cor definida por I8 (vermelho) e I9 (azul). A Repetidora vinculada espelha este sinal; as saídas não definem sua cor."
                      : "Cor definida apenas por I8 (vermelho) e I9 (azul). As saídas são desconsideradas."
                  }
                />
              ) : (
                <>
                  <Indication
                    name={online ? `${label} · acionamento` : `${label} · último acionamento`}
                    aspect={actuation.aspect}
                    description={
                      actuation.forcedRed
                        ? "Saída 2 = 1: prioridade de vermelho; Saída 1 efetiva = 0."
                        : `Saída 2 = 0: segue Saída 1 = ${data.outputs["1"]}.`
                    }
                  />
                  <Indication name={`${label} · retorno I8 / I9`} aspect={data.principal.aspect} />
                  {!linkedRepeater ? (
                    <Indication
                      name={online ? "Repetidora · I14 / I15" : "Repetidora · último retorno"}
                      aspect={data.repeater.aspect}
                    />
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          <div>
            <h4 className="tech-label mb-1">Correntes das sinaleiras</h4>
            <Value label={`${label} · vermelha`} value={number(data.analog[0])} />
            <Value label={`${label} · azul`} value={number(data.analog[1])} />
            {device.hasRepeater && !linkedRepeater ? (
              <>
                <Value label="Repetidora · vermelha" value={number(data.analog[2])} />
                <Value label="Repetidora · azul" value={number(data.analog[3])} />
              </>
            ) : null}
          </div>
          <div>
            <h4 className="tech-label mb-1">Alimentação</h4>
            <Value label="Tensão do banco de baterias" value={number(data.analog[4])} />
            <Value label="Corrente consumida" value={number(data.analog[5])} />
            <Value label="Tensão do painel solar" value={number(data.analog[6])} />
            <Value label="Corrente de carregamento" value={number(data.analog[7])} />
          </div>
          <Value label="Código informado pelo equipamento" value={data.errorCode} />
          <p className="text-[10px] text-muted-foreground">
            A descrição dos códigos será cadastrada na próxima definição dos alarmes.
          </p>
          <details className="rounded border border-border px-3 py-2">
            <summary className="cursor-pointer font-mono text-[10px] text-muted-foreground">
              Entradas e saídas
            </summary>
            <div className="mt-2">
              {device.hasRepeater ? (
                <>
                  <Value label="Saída 1 · valor recebido" value={data.outputs["1"]} />
                  <Value
                    label={
                      linkedRepeater
                        ? "Saída 1 · cálculo diagnóstico"
                        : "Saída 1 · estado efetivo calculado"
                    }
                    value={actuation.effectiveOutput1}
                  />
                </>
              ) : null}
              {device.equipmentRole !== "REPETIDORA" ? (
                <>
                  <Value label="I8 · retorno vermelho" value={data.inputs["8"]} />
                  <Value label="I9 · retorno azul" value={data.inputs["9"]} />
                </>
              ) : null}
              {device.equipmentRole === "DESVIO" ? (
                <>
                  <Value
                    label="I10 · retorno secundário"
                    value={data.inputs["10"] ?? "Não informado"}
                  />
                  <Value
                    label="I11 · retorno secundário"
                    value={data.inputs["11"] ?? "Não informado"}
                  />
                </>
              ) : null}
              {device.hasRepeater ? (
                <>
                  <Value
                    label={
                      linkedRepeater
                        ? "Saída 2 · valor recebido (sem efeito na cor)"
                        : "Saída 2 · prioridade de vermelho"
                    }
                    value={data.outputs["2"]}
                  />
                  <Value label="I12 · auxiliar vermelho principal" value={data.inputs["12"]} />
                  <Value label="I13 · auxiliar azul principal" value={data.inputs["13"]} />
                  <Value label="I14 · vermelho repetidora" value={data.inputs["14"]} />
                  <Value label="I15 · azul repetidora" value={data.inputs["15"]} />
                </>
              ) : null}
              <Value label="QoS recebido" value={device.qos ?? "—"} />
              <Value label="Publicação retida" value={device.retained ? "Sim" : "Não"} />
            </div>
          </details>
          {linkedRepeaters.map((linkedRepeater) => (
            <details key={linkedRepeater.token} className="rounded border border-border px-3 py-2">
              <summary className="cursor-pointer font-mono text-xs text-primary">
                Placa repetidora · {linkedRepeater.token}
              </summary>
              <EquipmentDetails device={linkedRepeater} />
            </details>
          ))}
        </>
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Conecte a leitura dos equipamentos para consultar os últimos dados recebidos deste token.
        </p>
      )}
    </section>
  );
}
