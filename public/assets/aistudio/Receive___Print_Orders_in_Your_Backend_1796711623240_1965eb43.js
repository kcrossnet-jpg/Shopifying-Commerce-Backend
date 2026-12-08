async function loadAdminOrders() {
  const token = localStorage.getItem("adminToken");
  const response = await fetch("https://your-backend-domain.com/api/orders", {
    headers: {
      "Authorization": `Bearer ${token}`
    }
  });

  if (!response.ok) {
    console.error("Failed to load orders");
    return;
  }

  const orders = await response.json();
  renderOrdersTable(orders);
}

function renderOrdersTable(orders) {
  const container = document.getElementById("orders-list");
  container.innerHTML = orders.map(order => `
    <div class="order-card">
      <strong>Order #${order.id}</strong> — ${order.status}
      <p>Customer: ${order.customer_name} (${order.phone})</p>
      <p>Total: ₹${order.total}</p>
      <button onclick='printOrderReceipt(${JSON.stringify(order)})'>Print Order</button>
    </div>
  `).join("");
}