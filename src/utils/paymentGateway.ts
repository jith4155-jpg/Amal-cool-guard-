import type { StorePaymentSettings } from './storeSync';

export interface GatewayFailurePayload {
  code?: string;
  reason?: string;
  message: string;
  at: string;
}

export interface GatewayMeta {
  hasApiKey: boolean;
  enabled: boolean;
  mode: 'test' | 'live';
  raw: string;
  razorpayKey: string | null;
  isRazorpayKeyValid: boolean;
  cashfreeSessionId: string | null;
  apiEndpoint: string | null;
  gatewayUrl: string | null;
}

export function parseGatewayMetaFromSettings(settingsObj: StorePaymentSettings): GatewayMeta {
  const raw = (settingsObj.paymentGatewayCode || '').trim();
  const hasApiKey = raw.length > 0;
  const rzpMatch = raw.match(/rzp_(?:test|live)_[A-Za-z0-9]+/);
  const razorpayKey = rzpMatch ? rzpMatch[0] : null;
  const isRazorpayKeyValid = Boolean(
    razorpayKey && /^rzp_(?:test|live)_[A-Za-z0-9]{10,}$/.test(razorpayKey)
  );

  let cashfreeSessionId: string | null = null;
  const cfSessionMatch = raw.match(/session_[A-Za-z0-9_-]{8,}/);
  if (cfSessionMatch) {
    cashfreeSessionId = cfSessionMatch[0];
  }

  let apiEndpoint: string | null = null;
  try {
    if (raw.startsWith('{') && raw.endsWith('}')) {
      const parsed = JSON.parse(raw);
      const cfCand = parsed?.payment_session_id || parsed?.paymentSessionId || parsed?.sessionId;
      if (typeof cfCand === 'string' && cfCand.trim()) {
        cashfreeSessionId = cfCand.trim();
      }
      const candidate = parsed?.apiUrl || parsed?.endpoint || parsed?.paymentUrl || parsed?.url;
      if (typeof candidate === 'string' && /^https:\/\//i.test(candidate.trim())) {
        apiEndpoint = candidate.trim();
      }
    }
  } catch {
    // ignore non-JSON gateway config
  }

  const urlMatch = raw.match(/https:\/\/[^\s"'<>]+/i);
  const urlCandidate =
    urlMatch &&
    !urlMatch[0].includes('checkout.razorpay.com') &&
    !urlMatch[0].includes('sdk.cashfree.com')
      ? urlMatch[0]
      : null;
  if (!apiEndpoint && urlCandidate && !/<script/i.test(raw)) {
    apiEndpoint = urlCandidate;
  }

  return {
    hasApiKey,
    enabled: Boolean(settingsObj.enablePaymentGateway && hasApiKey),
    mode: settingsObj.paymentGatewayMode === 'live' ? 'live' : 'test',
    raw,
    razorpayKey,
    isRazorpayKeyValid,
    cashfreeSessionId,
    apiEndpoint,
    gatewayUrl: urlCandidate,
  };
}

function loadScriptOnce(src: string, globalProp: string): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as any)[globalProp]) return Promise.resolve(true);
  return new Promise(resolve => {
    const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(Boolean((window as any)[globalProp])), {
        once: true,
      });
      existingScript.addEventListener('error', () => resolve(false), { once: true });
      setTimeout(() => resolve(Boolean((window as any)[globalProp])), 3500);
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve(Boolean((window as any)[globalProp]));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function runPaymentGatewaySdkCheckout(params: {
  settings: StorePaymentSettings;
  payableAmount: number;
  description: string;
  customerName: string;
  phoneNumber: string;
  email?: string;
  productId: string;
  productName: string;
  methodChannel?: string;
  themeColor?: string;
  onSuccess: (paymentId: string) => void | Promise<void>;
  onFailure: (failure: GatewayFailurePayload) => void;
}): Promise<void> {
  const {
    settings,
    payableAmount,
    description,
    customerName,
    phoneNumber,
    email = '',
    productId,
    productName,
    methodChannel = 'Gateway',
    themeColor = '#059669',
    onSuccess,
    onFailure,
  } = params;

  const gw = parseGatewayMetaFromSettings(settings);
  if (!gw.hasApiKey) {
    onFailure({
      code: 'API_KEY_MISSING',
      message:
        'Online Payment Gateway is not active yet. Please add the Payment Gateway API Key in the Admin Panel.',
      at: new Date().toLocaleTimeString(),
    });
    return;
  }

  const refCode = `${methodChannel.toUpperCase()}${String(Date.now()).slice(-6)}${Math.floor(
    10 + Math.random() * 89
  )}`;

  // 1. Razorpay Checkout SDK
  if (gw.razorpayKey) {
    if (!gw.isRazorpayKeyValid) {
      onFailure({
        code: 'INVALID_API_KEY',
        message:
          'Payment Failed or Cancelled — Order Not Placed (Invalid Razorpay Key ID in Admin Panel).',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    const loaded = await loadScriptOnce(
      'https://checkout.razorpay.com/v1/checkout.js',
      'Razorpay'
    );
    if (!loaded || !(window as any).Razorpay) {
      onFailure({
        code: 'GATEWAY_SDK_ERROR',
        message:
          'Payment Failed or Cancelled — Order Not Placed (Unable to load Payment Gateway SDK).',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    try {
      let settled = false;
      let failed = false;
      const rzp = new (window as any).Razorpay({
        key: gw.razorpayKey,
        amount: Math.max(100, Math.round(payableAmount * 100)),
        currency: 'INR',
        name: 'Amal Coolguard',
        description: `${description} (${refCode})`,
        prefill: {
          name: (customerName || 'Customer').trim(),
          contact: (phoneNumber || '').trim(),
          email,
        },
        method: {
          upi: true,
          card: true,
          netbanking: true,
          wallet: true,
          emi: false,
          paylater: false,
        },
        theme: { color: themeColor },
        handler: async (response: any) => {
          const paymentId = String(response?.razorpay_payment_id || '').trim();
          if (!paymentId) {
            failed = true;
            onFailure({
              code: 'MISSING_PAYMENT_ID',
              message: 'Payment Failed or Cancelled — Order Not Placed',
              at: new Date().toLocaleTimeString(),
            });
            return;
          }
          settled = true;
          await onSuccess(paymentId);
        },
        modal: {
          ondismiss: () => {
            if (!settled && !failed) {
              onFailure({
                code: 'PAYMENT_CANCELLED',
                message: 'Payment Failed or Cancelled — Order Not Placed',
                at: new Date().toLocaleTimeString(),
              });
            }
          },
        },
      });
      rzp.on('payment.failed', (failEvent: any) => {
        failed = true;
        const desc = String(failEvent?.error?.description || '').trim();
        onFailure({
          code: failEvent?.error?.code || 'PAYMENT_FAILED',
          reason: failEvent?.error?.reason || '',
          message: desc
            ? `Payment Failed or Cancelled — Order Not Placed (${desc})`
            : 'Payment Failed or Cancelled — Order Not Placed',
          at: new Date().toLocaleTimeString(),
        });
      });
      rzp.open();
      return;
    } catch (err: any) {
      onFailure({
        code: 'GATEWAY_LAUNCH_FAILED',
        message: err?.message
          ? `Payment Failed or Cancelled — Order Not Placed (${err.message})`
          : 'Payment Failed or Cancelled — Order Not Placed',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }
  }

  // 2. Cashfree Checkout SDK
  if (gw.cashfreeSessionId) {
    const loaded = await loadScriptOnce(
      'https://sdk.cashfree.com/js/v3/cashfree.js',
      'Cashfree'
    );
    if (!loaded || typeof (window as any).Cashfree !== 'function') {
      onFailure({
        code: 'CASHFREE_SDK_ERROR',
        message:
          'Payment Failed or Cancelled — Order Not Placed (Unable to load Cashfree SDK).',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }

    try {
      const cashfree = (window as any).Cashfree({
        mode: gw.mode === 'live' ? 'production' : 'sandbox',
      });
      const result = await cashfree.checkout({
        paymentSessionId: gw.cashfreeSessionId,
        redirectTarget: '_modal',
      });
      const txId = String(
        result?.paymentDetails?.paymentId ||
          result?.paymentDetails?.cfPaymentId ||
          result?.paymentDetails?.transactionId ||
          ''
      ).trim();
      if (result?.error || !txId) {
        const cfReason = result?.error?.message ? ` (${result.error.message})` : '';
        onFailure({
          code: result?.error?.code || 'PAYMENT_FAILED',
          message: `Payment Failed or Cancelled — Order Not Placed${cfReason}`,
          at: new Date().toLocaleTimeString(),
        });
        return;
      }
      await onSuccess(txId);
      return;
    } catch (cfErr: any) {
      onFailure({
        code: 'CASHFREE_ERROR',
        message: cfErr?.message
          ? `Payment Failed or Cancelled — Order Not Placed (${cfErr.message})`
          : 'Payment Failed or Cancelled — Order Not Placed',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }
  }

  // 3. Configured Backend Payment Verification API Endpoint
  if (gw.apiEndpoint) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(gw.apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          refCode,
          method: methodChannel,
          amount: payableAmount,
          currency: 'INR',
          productId,
          productName,
          customerName,
          phoneNumber,
          mode: gw.mode,
        }),
      });
      window.clearTimeout(timeoutId);
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      const statusStr = String(data?.status || '').toLowerCase();
      const txId = String(
        data?.payment_id ||
          data?.paymentId ||
          data?.transactionId ||
          data?.razorpay_payment_id ||
          ''
      ).trim();
      const isPaid =
        res.ok &&
        Boolean(txId) &&
        (data?.success === true ||
          data?.paid === true ||
          ['paid', 'captured', 'succeeded', 'success'].includes(statusStr));

      if (isPaid) {
        await onSuccess(txId);
        return;
      }

      const errDetail =
        data?.error || data?.message ? ` (${data.error || data.message})` : '';
      onFailure({
        code: String(data?.code || `HTTP_${res.status}`),
        message: `Payment Failed or Cancelled — Order Not Placed${errDetail}`,
        at: new Date().toLocaleTimeString(),
      });
      return;
    } catch (fetchErr: any) {
      window.clearTimeout(timeoutId);
      onFailure({
        code:
          fetchErr?.name === 'AbortError'
            ? 'GATEWAY_TIMEOUT'
            : 'GATEWAY_NETWORK_ERROR',
        message: 'Payment Failed or Cancelled — Order Not Placed',
        at: new Date().toLocaleTimeString(),
      });
      return;
    }
  }

  // 4. Unrecognized or unconfigured gateway key -> strict fail, never fake confirmation
  onFailure({
    code: 'UNSUPPORTED_GATEWAY_KEY',
    message:
      'Payment Failed or Cancelled — Order Not Placed (Please configure a valid Razorpay Key ID, Cashfree Session ID, or Gateway Endpoint in Admin Panel).',
    at: new Date().toLocaleTimeString(),
  });
}
