import { connect, type ConnectionsEnv } from "@clawnify/connections";

export interface CarrierEnv extends ConnectionsEnv {
  EASYPOST_API_KEY?: string;
  SHIPPO_API_KEY?: string;
}

export interface AddressInput {
  name: string;
  street1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

export interface LabelResult {
  provider: "easypost" | "shippo" | "manual";
  carrier: string;
  service: string;
  rateCents: number;
  trackingNumber: string;
  trackingUrl: string;
  labelUrl: string;
}

export async function getCarrierConnectionStatus(env: CarrierEnv): Promise<{
  easypost: boolean;
  shippo: boolean;
}> {
  let easypost = Boolean(env.EASYPOST_API_KEY);
  let shippo = Boolean(env.SHIPPO_API_KEY);
  if (env.CREDENTIALS && env.CLAWNIFY_ORG_ID) {
    try {
      const list = await env.CREDENTIALS.listConnected(env.CLAWNIFY_ORG_ID);
      if (list.includes("easypost")) easypost = true;
      if (list.includes("shippo")) shippo = true;
    } catch {
      // Ignore broker check failure.
    }
  }
  return { easypost, shippo };
}

/**
 * Whether the workspace has a connection for `service`. A broker that can't be
 * read throws rather than counting as "no connection", so a call never falls
 * through to a leftover env key while a connection exists.
 */
async function hasConnection(env: CarrierEnv, service: "easypost" | "shippo"): Promise<boolean> {
  if (!env.CREDENTIALS || !env.CLAWNIFY_ORG_ID) return false;
  return (await env.CREDENTIALS.listConnected(env.CLAWNIFY_ORG_ID)).includes(service);
}

/** On Clawnify a carrier comes only through its integration; the env key is
 *  for running the app outside Clawnify. */
function notConnected(env: CarrierEnv, label: string, envName: string): Error {
  return new Error(
    env.CREDENTIALS
      ? `${label} is not connected. Connect ${label} in Settings → Integrations.`
      : `${label} is not connected. Set ${envName}.`,
  );
}

/**
 * The workspace's connection when there is one, and its answer is final,
 * errors included. The env key serves only an install with no connection.
 */
async function callEasyPost<T>(
  env: CarrierEnv,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<T> {
  if (await hasConnection(env, "easypost")) {
    // Clawnify signs the call with the connection's current key. Throws on a
    // provider status of 400 or more, with EasyPost's answer in the message.
    return (await connect("easypost", env).rawRequest({ method: "POST", endpoint, body })) as T;
  }
  if (!env.EASYPOST_API_KEY) throw notConnected(env, "EasyPost", "EASYPOST_API_KEY");
  const auth = btoa(`${env.EASYPOST_API_KEY}:`);
  const res = await fetch(`https://api.easypost.com${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data.error?.message || `EasyPost HTTP ${res.status}`);
  }
  return data;
}

async function callShippo<T>(
  env: CarrierEnv,
  endpoint: string,
  body: Record<string, unknown>,
): Promise<T> {
  if (await hasConnection(env, "shippo")) {
    return (await connect("shippo", env).rawRequest({ method: "POST", endpoint, body })) as T;
  }
  if (!env.SHIPPO_API_KEY) throw notConnected(env, "Shippo", "SHIPPO_API_KEY");
  const res = await fetch(`https://api.goshippo.com${endpoint}`, {
    method: "POST",
    headers: {
      Authorization: `ShippoToken ${env.SHIPPO_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { detail?: string };
  if (!res.ok) {
    throw new Error(data.detail || `Shippo HTTP ${res.status}`);
  }
  return data;
}

/**
 * Buy the cheapest return shipping label via EasyPost or Shippo.
 *
 * EasyPost: POST /v2/shipments with `is_return: true`, then POST /v2/shipments/:id/buy.
 * Shippo: POST /shipments/ with `extra: { is_return: true }` (USPS/FedEx/UPS scan-based),
 * then POST /transactions/ on the cheapest rate.
 */
export async function buyReturnLabel(
  env: CarrierEnv,
  provider: "easypost" | "shippo",
  input: {
    reference: string;
    warehouse: AddressInput;
    customer: AddressInput;
    weightOz?: number;
  },
): Promise<LabelResult> {
  const weightOz = input.weightOz ?? 16;

  if (provider === "easypost") {
    // EasyPost automatically swaps from/to when is_return is true:
    // pass merchant as from_address and customer as to_address.
    const shipment = await callEasyPost<{
      id: string;
      rates: Array<{ id: string; carrier: string; service: string; rate: string }>;
    }>(env, "/v2/shipments", {
      shipment: {
        reference: input.reference,
        is_return: true,
        from_address: input.warehouse,
        to_address: input.customer,
        parcel: { length: 12, width: 9, height: 4, weight: weightOz },
      },
    });

    if (!shipment.rates?.length) {
      throw new Error("EasyPost returned no rates for this return address pair.");
    }
    const cheapest = [...shipment.rates].sort(
      (a, b) => Number.parseFloat(a.rate) - Number.parseFloat(b.rate),
    )[0];

    const bought = await callEasyPost<{
      tracking_code: string;
      tracker?: { public_url?: string };
      postage_label?: { label_pdf_url?: string | null; label_url?: string | null };
      selected_rate?: { carrier?: string; service?: string; rate?: string };
    }>(env, `/v2/shipments/${shipment.id}/buy`, {
      rate: { id: cheapest.id },
    });

    return {
      provider: "easypost",
      carrier: bought.selected_rate?.carrier || cheapest.carrier,
      service: bought.selected_rate?.service || cheapest.service,
      rateCents: Math.round(Number.parseFloat(bought.selected_rate?.rate || cheapest.rate) * 100),
      trackingNumber: bought.tracking_code || "",
      trackingUrl: bought.tracker?.public_url || "",
      labelUrl: bought.postage_label?.label_pdf_url || bought.postage_label?.label_url || "",
    };
  }

  // Shippo scan-based return label (USPS/FedEx/UPS): do not manually swap addresses when extra.is_return = true.
  const isUs = input.warehouse.country.toUpperCase() === "US" && input.customer.country.toUpperCase() === "US";
  const shipment = await callShippo<{
    rates: Array<{ object_id: string; provider: string; servicelevel?: { name?: string }; amount: string }>;
  }>(env, "/shipments/", {
    address_from: isUs ? input.warehouse : input.customer,
    address_to: isUs ? input.customer : input.warehouse,
    parcels: [
      {
        length: "12",
        width: "9",
        height: "4",
        distance_unit: "in",
        weight: String(weightOz),
        mass_unit: "oz",
      },
    ],
    ...(isUs ? { extra: { is_return: true } } : {}),
    async: false,
  });

  if (!shipment.rates?.length) {
    throw new Error("Shippo returned no rates for this return address pair.");
  }
  const cheapest = [...shipment.rates].sort(
    (a, b) => Number.parseFloat(a.amount) - Number.parseFloat(b.amount),
  )[0];

  const tx = await callShippo<{
    status: string;
    tracking_number?: string;
    tracking_url_provider?: string;
    label_url?: string;
    messages?: Array<{ text?: string }>;
  }>(env, "/transactions/", {
    rate: cheapest.object_id,
    label_file_type: "PDF",
    async: false,
  });

  if (tx.status !== "SUCCESS") {
    const msg = tx.messages?.map((m) => m.text).filter(Boolean).join("; ") || "Label purchase failed";
    throw new Error(`Shippo: ${msg}`);
  }

  return {
    provider: "shippo",
    carrier: cheapest.provider,
    service: cheapest.servicelevel?.name || "Return",
    rateCents: Math.round(Number.parseFloat(cheapest.amount) * 100),
    trackingNumber: tx.tracking_number || "",
    trackingUrl: tx.tracking_url_provider || "",
    labelUrl: tx.label_url || "",
  };
}
