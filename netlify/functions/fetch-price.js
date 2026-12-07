/*
fetch-price.js — scrapes the live GPU price from Delta’s website.
log-price.js (invoked at the end of fetch-price.js) — presumably logs the result to a file (should be data/prices.json).
price-history.mjs — reads from prices.json and computes percentage difference.
*/

export async function handler(event) {
  const gpuName = event.queryStringParameters?.gpu || 'H100';
  console.log("---LOG--- fetch-price.js - Received gpuName:", gpuName);

  const deltaPages = {
    "H100": "https://www.deltacomputer.com/nvidia-h100-80gb.html",
    "GH200": "https://www.deltacomputer.com/d14n-m2-gh-edu.html",
    "B300": "https://www.deltacomputer.com/nvidia-dgx-b300-2304gb.html",
    "A100": "Not Available",
    "A40": "Not Available",
    "L4": "https://www.deltacomputer.com/nvidia-l4.html",
    "L40": "https://www.deltacomputer.com/nvidia-l40s-48gb-edu-startup.html",
    "L40S": "https://www.deltacomputer.com/nvidia-l40s-48gb-edu-startup.html"
  };

  // Net per-GPU static baseline prices in EUR (excl. 19% VAT; main.js applies * 1.19)
  // B300 is derived from the 8-GPU DGX B300 node listing (€447,307.97 net / 8 GPUs ≈ €55,913)
  const staticPrices = {
    "H100": 25818,
    "GH200": 25000,
    "B300": 55913,
    "A100": 7264,
    "A40": 4275,
    "L4": 2200,
    "L40": 6024,
    "L40S": 6100
  };

  // Divisor for listings that sell multi-GPU nodes rather than a single GPU
  const gpusPerListing = {
    "B300": 8
  };

  const targetURL = deltaPages[gpuName];
  const staticPrice = staticPrices[gpuName];

  if (!targetURL) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: "GPU not recognized." })
    };
  }

  if (targetURL === "Not Available") {
    return {
      statusCode: 200,
      body: JSON.stringify({ gpu: gpuName, price: staticPrice, source: "static" })
    };
  }

  try {
    const res = await fetch(targetURL);
    const html = await res.text();
    const euroMatch =
      html.match(/(\d{1,3}(?:\.\d{3})*,\d{2})(?:[\s\u00A0]|&nbsp;|&#160;)*(?:€|&euro;)/i) ||
      html.match(/(?:€|&euro;)(?:[\s\u00A0]|&nbsp;|&#160;)*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
    const metaMatch =
      html.match(/itemprop=["']price["'][^>]*content=["'](\d+(?:\.\d+)?)["']/i) ||
      html.match(/property=["']product:price:amount["'][^>]*content=["'](\d+(?:\.\d+)?)["']/i);

    let normalized;

    if (euroMatch) {
      const priceRaw = euroMatch[1];
      normalized = parseFloat(priceRaw.replace(/\./g, '').replace(',', '.'));
    } else if (metaMatch) {
      normalized = parseFloat(metaMatch[1]);
    } else {
      console.warn("---LOG--- No price match found. Using static fallback.");
      return {
        statusCode: 200,
        body: JSON.stringify({ gpu: gpuName, price: staticPrice, source: "static" })
      };
    }

    const divisor = gpusPerListing[gpuName] || 1;
    normalized = parseFloat((normalized / divisor).toFixed(2));

    // Log to GitHub
    const baseUrl =
      process.env.DEPLOY_PRIME_URL ||
      process.env.URL ||
      (event.headers?.host ? `https://${event.headers.host}` : '');
    const logRes = await fetch(`${baseUrl}/.netlify/functions/log-price`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gpu: gpuName,
        livePrice: normalized,
        staticPrice: staticPrice
      })
    });

    if (!logRes.ok) console.warn("Logging failed:", await logRes.text());

    return {
      statusCode: 200,
      body: JSON.stringify({ gpu: gpuName, price: normalized, source: "live" })
    };
  } catch (err) {
    console.error("---LOG--- Error:", err.message);
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message })
    };
  }
}

