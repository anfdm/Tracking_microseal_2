const express = require('express');
const cors = require('cors');
const axios = require('axios');
const cron = require('node-cron');
require('dotenv').config({ path: './config.env' });

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// In-memory storage for tracking data
const trackingData = new Map();

// ✅ Only 2 warehouses as per client
const warehouseLocations = [
  { city: 'Los Angeles', state: 'CA', type: 'Fulfillment Center' },
  { city: 'Miami', state: 'FL', type: 'Distribution Center' }
];

// Tracking status templates
const trackingStatuses = [
  {
    id: 'order_received',
    title: 'ORDER RECEIVED',
    icon: 'ico-box',
    description: 'We have received your order and it\'s being prepared for shipment'
  },
  {
    id: 'packed_ready',
    title: 'PACKED AND READY',
    icon: 'ico-point-outline',
    description: 'Your package has been packed and is waiting to be picked up by the carrier'
  },
  {
    id: 'in_transit',
    title: 'IN TRANSIT',
    icon: 'ico-car',
    description: 'Your order is on the move and headed to the distribution center'
  },
  {
    id: 'temporary_delay',
    title: 'TEMPORARY DELAY',
    icon: 'ico-attention',
    description: 'There\'s a temporary delay with your shipment. Our team is already working on resolving the issue'
  },
  {
    id: 'out_for_delivery',
    title: 'OUT FOR DELIVERY',
    icon: 'ico-dandruff',
    description: 'Your package is almost there! It\'s currently out for delivery'
  },
  {
    id: 'delivered',
    title: 'DELIVERED',
    icon: 'ico-dandruff',
    description: 'Your package has been successfully delivered'
  }
];

// Create tracking data for an order
function createTrackingData(orderNumber, email, shopifyOrder) {
  const trackingId = `TRK${Date.now()}`;
  const displayOrderNumber = shopifyOrder ? shopifyOrder.name || orderNumber : orderNumber;

  // Default: Los Angeles (for East Coast + others)
  let assignedWarehouse = warehouseLocations[0];

  const shippingAddress = shopifyOrder.shipping_address || shopifyOrder.billing_address;
  const customerState = shippingAddress?.province_code;

  // ✅ WEST COAST STATES → assign Miami
  const westCoastStates = ['CA', 'OR', 'WA', 'NV', 'AZ', 'HI', 'AK'];
  if (customerState && westCoastStates.includes(customerState)) {
    assignedWarehouse = warehouseLocations[1]; // Miami, FL
  }

  const tracking = {
    id: trackingId,
    orderNumber: displayOrderNumber,
    email,
    shopifyOrder,
    warehouses: [assignedWarehouse],
    currentStep: 0,
    steps: [],
    createdAt: shopifyOrder?.created_at ? new Date(shopifyOrder.created_at) : new Date(),
    lastUpdated: new Date()
  };

  // ✅ Get real delivery location from shipping address
  // const deliveryLocation = shippingAddress && shippingAddress.city && shippingAddress.province_code
  //   ? `${shippingAddress.city}, ${shippingAddress.province_code}`
  //   : 'Local Facility';


   // *** New Code For Testing Purposes Only Country Start province_code ***
// ✅ Get real delivery location from shipping address
let deliveryLocation = 'Local Facility';

if (shippingAddress && shippingAddress.city) {
  const city = shippingAddress.city;
  const countryCode = shippingAddress.country_code || '';
  const provinceCode = shippingAddress.province_code || '';

  // Map common country codes to friendly names
  const countryMap = {
    GB: 'UK',
    US: 'USA',
    CA: 'CA',
    AU: 'AUS',
    NZ: 'NZ'
  };

  // Format display country name
  const displayCountry = countryMap[countryCode] || countryCode;

  // ✅ If US, show "City, State"
  // ✅ For all other countries, show "City, Country"
  if (countryCode === 'US' && provinceCode) {
    deliveryLocation = `${city}, ${provinceCode}`;
  } else {
    deliveryLocation = `${city}, ${displayCountry}`;
  }
}


    // *** New Code For Testing Purposes Only Country End ***

  // Assign warehouse to first 4 steps, real delivery location to last 2
  // tracking.steps = trackingStatuses.map((status, index) => ({
  //   ...status,
  //   location: index < 4 
  //     ? `${assignedWarehouse.city}, ${assignedWarehouse.state}` 
  //     : deliveryLocation, // ✅ Real delivery location
  //   completed: false,
  //   completedAt: null
  // }));

   // * New code start

  // ✅ Adjust warehouse location format for international orders
const isInternational = shippingAddress?.country_code && shippingAddress.country_code !== 'US';
const warehouseLocation = isInternational
  ? `${assignedWarehouse.city}, USA`
  : `${assignedWarehouse.city}, ${assignedWarehouse.state}`;

// Assign warehouse to first 4 steps, real delivery location to last 2
tracking.steps = trackingStatuses.map((status, index) => ({
  ...status,
  location: index < 4 
    ? warehouseLocation // ✅ Smarter warehouse location
    : deliveryLocation, // ✅ Real delivery location
  completed: false,
  completedAt: null
}));


  // * New code end

  trackingData.set(orderNumber, tracking);
  return tracking;
}

// Update tracking progress with fulfillment logic
function updateTrackingProgress(orderNumber) {
  const tracking = trackingData.get(orderNumber);
  if (!tracking) return;

  const now = new Date();
  const createdAt = new Date(tracking.createdAt);
  const daysElapsed = Math.floor((now - createdAt) / (1000 * 60 * 60 * 24));

  let currentStep = 0;

  // ✅ FULFILLMENT-BASED LOGIC (as per client request)
  if (tracking.shopifyOrder?.fulfillment_status === 'fulfilled') {
    // Order is fulfilled → jump directly to DELIVERED (Step 6)
    currentStep = 5;
  } else {
    // Order not fulfilled → simulate up to OUT FOR DELIVERY (Step 5) over 7 days
    if (daysElapsed >= 7) currentStep = 4; // OUT FOR DELIVERY
    else if (daysElapsed >= 6) currentStep = 3; // TEMPORARY DELAY
    else if (daysElapsed >= 3) currentStep = 2; // IN TRANSIT
    else if (daysElapsed >= 1) currentStep = 1; // PACKED AND READY
    else currentStep = 0; // ORDER RECEIVED
    // Note: DELIVERED (Step 6) is ONLY for fulfilled orders
  }

  // Mark steps as completed
  for (let i = 0; i <= currentStep; i++) {
    if (!tracking.steps[i].completed) {
      tracking.steps[i].completed = true;
      tracking.steps[i].completedAt = new Date(createdAt.getTime() + (i * 2 * 24 * 60 * 60 * 1000));
    }
  }

  if (tracking.currentStep !== currentStep) {
    console.log(`📦 Order ${orderNumber} progressed from Step ${tracking.currentStep + 1} → Step ${currentStep + 1} (Day ${daysElapsed}, fulfilled: ${!!tracking.shopifyOrder?.fulfillment_status})`);
  }

  tracking.currentStep = currentStep;
  tracking.lastUpdated = now;
}

// Shopify API integration
async function fetchShopifyOrder(orderNumber) {
  try {
    const shopDomain = process.env.SHOPIFY_SHOP_DOMAIN;
    const accessToken = process.env.SHOPIFY_ACCESS_TOKEN;
    const apiVersion = process.env.SHOPIFY_API_VERSION;

    let response = await axios.get(
      `https://${shopDomain}/admin/api/${apiVersion}/orders.json?name=${orderNumber}`,
      {
        headers: {
          'X-Shopify-Access-Token': accessToken,
          'Content-Type': 'application/json'
        }
      }
    );

    if (response.data.orders && response.data.orders.length > 0) {
      return response.data.orders[0];
    }

    response = await axios.get(
      `https://${shopDomain}/admin/api/${apiVersion}/orders/${orderNumber}.json`,
      {
        headers: {
          'X-Shopify-Access-Token': accessToken,
          'Content-Type': 'application/json'
        }
      }
    );

    return response.data.order;
  } catch (error) {
    console.error('Error fetching Shopify order:', error.message);
    return null;
  }
}

// POST /api/track - Submit tracking request
app.post('/api/track', async (req, res) => {
  try {
    const { orderNumber, emailAddress } = req.body;

    if (!orderNumber || !emailAddress) {
      return res.status(400).json({ error: 'Order number and email are required' });
    }

    const shopifyOrder = await fetchShopifyOrder(orderNumber);
    if (!shopifyOrder) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (shopifyOrder.email !== emailAddress) {
      return res.status(400).json({ error: 'Email does not match order' });
    }

    // ✅ Block non-physical products
    const hasPhysicalProduct = shopifyOrder.line_items.some(item => 
      item.requires_shipping === true
    );
    if (!hasPhysicalProduct) {
      return res.status(400).json({ 
        error: 'Tracking is only available for orders with physical products.' 
      });
    }

    let tracking = trackingData.get(orderNumber);
    if (!tracking) {
      tracking = createTrackingData(orderNumber, emailAddress, shopifyOrder);
    } else {
      // ✅ Update Shopify order data (in case fulfillment status changed)
      tracking.shopifyOrder = shopifyOrder;
    }

    updateTrackingProgress(orderNumber);

    res.json({
      success: true,
      trackingId: tracking.id,
      redirectUrl: `/track/${orderNumber}`
    });

  } catch (error) {
    console.error('Error processing tracking request:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/tracking/:orderNumber - Get tracking data
app.get('/api/tracking/:orderNumber', async (req, res) => {
  try {
    const { orderNumber } = req.params;
    const tracking = trackingData.get(orderNumber);

    if (!tracking) {
      return res.status(404).json({ error: 'Tracking not found' });
    }

    // ✅ Re-fetch Shopify order to get latest fulfillment_status
    const freshOrder = await fetchShopifyOrder(orderNumber);
    if (freshOrder) {
      tracking.shopifyOrder = freshOrder;
    }

    updateTrackingProgress(orderNumber);

    // ✅ HIDE "TEMPORARY DELAY" until Day 6 (currentStep >= 3)
    const visibleSteps = tracking.steps.filter((step, index) => {
      if (index === 3) return tracking.currentStep >= 3; // Step 4 = TEMPORARY DELAY
      return true;
    });

    res.json({
      success: true,
      tracking: {
        orderNumber: tracking.orderNumber,
        email: tracking.email,
        currentStep: tracking.currentStep,
        steps: visibleSteps,
        warehouses: tracking.warehouses,
        // ✅ ADD shippingCountry
        shippingCountry: tracking.shopifyOrder?.shipping_address?.country_code || 'US',
        createdAt: tracking.createdAt.toISOString(),
        lastUpdated: tracking.lastUpdated.toISOString()
      }
    });

  } catch (error) {
    console.error('Error fetching tracking ', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Cron job to update tracking progress every hour
cron.schedule('0 * * * *', async () => {
  console.log(`[CRON ${new Date().toISOString()}] 🔄 Updating all tracking progress...`);
  let updatedCount = 0;
  
  // Convert Map to array to handle async properly
  const promises = [];
  for (const [orderNumber, tracking] of trackingData.entries()) {
    promises.push((async () => {
      // ✅ Re-fetch order to get latest fulfillment_status
      const freshOrder = await fetchShopifyOrder(orderNumber);
      if (freshOrder) {
        tracking.shopifyOrder = freshOrder;
      }
      const oldStep = tracking.currentStep;
      updateTrackingProgress(orderNumber);
      if (tracking.currentStep !== oldStep) {
        updatedCount++;
      }
    })());
  }
  
  await Promise.all(promises);
  console.log(`[CRON] ✅ Updated ${updatedCount} orders`);
});

// Start server (API-only — no frontend file serving for Render)
app.listen(PORT, () => {
  console.log(`🚀 API Server running on port ${PORT}`);
  console.log(`📌 Endpoints: POST /api/track, GET /api/tracking/:orderNumber`);
});