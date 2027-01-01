// cart.js — ordering cart + checkout for order.html
// Works with the markup in order.html and the styles in cart.css.

// ── SETTINGS — change these ─────────────────────────────
const WHATSAPP_NUMBER = '60125033639'; // country code + number, digits only
const BOOKING_FEE = 3.50;              // RM, charged once per order
const PAYMENT_URL = 'https://payment.tngdigital.com.my/sc/bDLokKMXr1';
const CART_STORAGE_KEY = 'pakdin-cart';
const HISTORY_STORAGE_KEY = 'pakdin-order-history';


// ── HELPERS ─────────────────────────────────────────────
// Money is kept in cents so 14.90 + 11.90 never turns into 26.799999…
const toCents = (rm) => Math.round(rm * 100);
const formatRM = (cents) => 'RM ' + (cents / 100).toFixed(2);

function loadCart() {
    try {
        const saved = JSON.parse(localStorage.getItem(CART_STORAGE_KEY));
        if (Array.isArray(saved)) {
            return saved.filter(function (i) {
                return i && typeof i.name === 'string' &&
                       Number.isFinite(i.cents) && Number.isInteger(i.qty) && i.qty > 0;
            });
        }
    } catch (e) { /* storage blocked or empty — start with an empty cart */ }
    return [];
}

function saveCart() {
    try {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch (e) { /* ignore */ }
}

let cart = loadCart();
let paymentUnlocked = false;

function fieldValue(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
}

// "14:30" -> "2:30 PM"
function formatTime(value) {
    const parts = value.split(':');
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (Number.isNaN(h) || Number.isNaN(m)) return value;
    const suffix = h >= 12 ? 'PM' : 'AM';
    return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + ' ' + suffix;
}

function orderReference() {
    const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return 'PD-' + day + '-' + String(Date.now()).slice(-3);
}

function showHint(text) {
    const el = document.getElementById('cartHint');
    if (el) el.textContent = text;
}

function changeCardQty(button, delta) {
    const value = button.parentElement.querySelector('b');
    value.textContent = Math.max(1, Number(value.textContent) + delta);
}

function addCardToCart(button, name, price) {
    const qty = Number(button.parentElement.querySelector('.card-qty b').textContent) || 1;
    for (let i = 0; i < qty; i += 1) addToCart(name, price);
    button.parentElement.querySelector('.card-qty b').textContent = '1';
}

function updateOpeningStatus() {
    const el = document.getElementById('openStatus');
    if (!el) return;
    const day = new Date().getDay();
    const hour = new Date().getHours();
    const open = day !== 0 && hour >= 8 && hour < 20;
    el.textContent = open ? 'Open now for pickup' : 'Currently closed — order ahead on WhatsApp';
    el.parentElement.classList.toggle('is-closed', !open);
}

let confirmationTrigger;

function showConfirmation() {
    if (!cart.length) return;
    const summary = document.getElementById('confirmSummary');
    if (summary) summary.innerHTML = '<div class="confirm-reference">Order reference: <strong>' + orderReference() + '</strong></div>' + cart.map(function (i) {
        return '<div class="confirm-row"><span>' + i.qty + ' × ' + i.name + '</span><strong>' + formatRM(i.cents * i.qty) + '</strong></div>';
    }).join('') + '<div class="confirm-row confirm-total"><span>Total with booking fee</span><strong>' + document.getElementById('cartTotal').textContent + '</strong></div>';
    const overlay = document.getElementById('confirmOverlay');
    confirmationTrigger = document.activeElement;
    overlay.hidden = false;
    overlay.querySelector('.cart-close').focus();
}

function closeConfirmation() {
    const overlay = document.getElementById('confirmOverlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if (confirmationTrigger?.isConnected) confirmationTrigger.focus();
    confirmationTrigger = null;
}

function confirmAndSend() {
    saveOrderHistory();
    saveOrderToSupabase();
    closeConfirmation();
    openWhatsAppOrder();
}

async function saveOrderToSupabase() {
    if (!window.supabase || !window.PAKDIN_SUPABASE_URL || !cart.length) return;
    const db = supabase.createClient(window.PAKDIN_SUPABASE_URL, window.PAKDIN_SUPABASE_ANON_KEY);
    const subtotal = cart.reduce((sum, i) => sum + i.cents * i.qty, 0) / 100;
    const reference = orderReference();
    const { data, error } = await db.from('orders').insert({ reference, customer_name: fieldValue('orderName'), phone: fieldValue('orderPhone'), pickup_date: fieldValue('orderDate'), pickup_time: fieldValue('orderTime'), subtotal, booking_fee: BOOKING_FEE, total: subtotal + BOOKING_FEE, payment_status: 'pending', order_status: 'new' }).select('id').single();
    if (error || !data) return;
    await db.from('order_items').insert(cart.map(i => ({ order_id: data.id, name_snapshot: i.name, price_snapshot: i.cents / 100, quantity: i.qty })));
}

function saveOrderHistory() {
    try {
        const history = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
        history.unshift({ date: new Date().toISOString(), items: cart.map(function (i) { return { name: i.name, qty: i.qty, cents: i.cents }; }) });
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 5)));
    } catch (e) { /* ignore storage errors */ }
}

function downloadReceipt() {
    if (!cart.length) return;
    const subtotal = cart.reduce((sum, i) => sum + i.cents * i.qty, 0);
    const reference = orderReference();
    const pdfApi = window.jspdf;
    if (!pdfApi || !pdfApi.jsPDF) { window.print(); return; }
    const pdf = new pdfApi.jsPDF();
    let y = 20;
    const write = (text, size = 11, gap = 7) => { pdf.setFontSize(size); pdf.text(String(text), 18, y); y += gap; };
    write('PAK DIN NASI DALCHA', 18, 10);
    write('Order receipt — ' + reference, 12, 10);
    pdf.line(18, y, 192, y); y += 9;
    write('Customer: ' + fieldValue('orderName'));
    write('Phone: ' + fieldValue('orderPhone'));
    write('Pickup date: ' + fieldValue('orderDate'));
    write('Pickup time: ' + formatTime(fieldValue('orderTime')), 11, 10);
    cart.forEach(i => write(i.qty + ' x ' + i.name + ' — ' + formatRM(i.cents * i.qty)));
    y += 3;
    write('Food subtotal: ' + formatRM(subtotal));
    write('Booking fee: ' + formatRM(toCents(BOOKING_FEE)));
    write('Total: ' + formatRM(subtotal + toCents(BOOKING_FEE)), 14, 10);
    write('Payment status: Pending confirmation');
    const note = pdf.splitTextToSize('Pickup only · 613 Jalan Jelutong, Jelutong, Penang', 174);
    pdf.text(note, 18, y);
    pdf.save(reference + '-receipt.pdf');
}


// ── CART ACTIONS (called from the buttons in order.html) ──
function addToCart(name, price) {
    const existing = cart.find(function (i) { return i.name === name; });
    if (existing) {
        existing.qty += 1;
    } else {
        cart.push({ name: name, cents: toCents(price), qty: 1 });
    }
    saveCart();
    renderCart();
    pulseFab();
}

function changeQty(name, delta) {
    const item = cart.find(function (i) { return i.name === name; });
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) {
        cart = cart.filter(function (i) { return i !== item; });
    }
    saveCart();
    renderCart();
}

function openCart() {
    const drawer = document.getElementById('cartDrawer');
    const overlay = document.getElementById('cartOverlay');
    if (!drawer) return;
    drawer.inert = false;
    drawer.classList.add('cart-open');
    drawer.setAttribute('aria-hidden', 'false');
    if (overlay) overlay.classList.add('active');
    drawer.querySelector('.cart-close').focus();
}

function closeCart() {
    const drawer = document.getElementById('cartDrawer');
    const overlay = document.getElementById('cartOverlay');
    if (!drawer) return;
    if (!drawer.classList.contains('cart-open')) return;
    closeConfirmation();
    document.querySelector('.cart-fab').focus();
    drawer.inert = true;
    drawer.classList.remove('cart-open');
    drawer.setAttribute('aria-hidden', 'true');
    if (overlay) overlay.classList.remove('active');
}

function sendOrderWhatsApp() {
    if (!cart.length) return;

    // Name is required so the order can be prepared and collected
    const name = fieldValue('orderName');
    const phone = fieldValue('orderPhone');
    const date = fieldValue('orderDate');
    const time = fieldValue('orderTime');
    if (!name) {
        showHint('Please enter your name so we can prepare your order.');
        const nameField = document.getElementById('orderName');
        if (nameField) nameField.focus();
        return;
    }
    if (!phone || !/^[+\d][\d\s-]{7,}$/.test(phone)) { showHint('Please enter a valid phone number.'); return; }
    if (!date || !time) { showHint('Please choose both a pickup date and time.'); return; }
    if (new Date(date + 'T00:00:00') < new Date(new Date().toDateString())) { showHint('Pickup date cannot be in the past.'); return; }
    showHint('');
    showConfirmation();
}

function openWhatsAppOrder() {
    const name = fieldValue('orderName');
    const phone = fieldValue('orderPhone');
    const date = fieldValue('orderDate');
    const time = fieldValue('orderTime');
    const note = fieldValue('orderNote');

    const subtotal = cart.reduce(function (sum, i) { return sum + i.cents * i.qty; }, 0);
    const fee = toCents(BOOKING_FEE);

    const lines = ['Order reference: ' + orderReference(), 'Hello Pak Din, I would like to place an order for self-pickup:', ''];
    cart.forEach(function (i) {
        lines.push(i.qty + ' x ' + i.name + ' — ' + formatRM(i.cents * i.qty));
    });
    lines.push('');
    lines.push('Food total (pay at pickup): ' + formatRM(subtotal));
    lines.push('Booking fee (paid online): ' + formatRM(fee));
    lines.push('');
    lines.push('Name: ' + name);
    if (phone) lines.push('Phone: ' + phone);
    if (time) lines.push('Pickup time: ' + formatTime(time));
    if (date) lines.push('Pickup date: ' + date);
    if (note) lines.push('Note: ' + note);

    const url = 'https://wa.me/' + WHATSAPP_NUMBER +
                '?text=' + encodeURIComponent(lines.join('\n'));
    window.open(url, '_blank', 'noopener');
}

function payServiceFee() {
    if (!cart.length) return;
    if (!PAYMENT_URL) {
        alert('Online payment is not set up yet. Please send your order by WhatsApp and we will confirm the booking fee with you.');
        return;
    }
    window.open(PAYMENT_URL, '_blank', 'noopener');
    paymentUnlocked = false;
    const unlock = document.getElementById('paymentUnlock');
    if (unlock) unlock.hidden = false;
    showHint('After paying the booking fee, tap “I’ve paid — continue to WhatsApp”.');
}

function unlockWhatsAppOrder() {
    paymentUnlocked = true;
    const send = document.querySelector('.cart-btn-whatsapp');
    const unlock = document.getElementById('paymentUnlock');
    if (send) send.disabled = false;
    if (unlock) unlock.hidden = true;
    showHint('Payment step completed. You can now review and send your order.');
}


// ── DRAWING THE CART ────────────────────────────────────
function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function makeQtyButton(action, name, label, symbol) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.action = action;
    btn.dataset.name = name;
    btn.setAttribute('aria-label', label + ' ' + name);
    btn.textContent = symbol;
    return btn;
}

function renderCart() {
    const list = document.getElementById('cartItems');
    const emptyMsg = document.getElementById('cartEmpty');
    const badge = document.getElementById('cartCount');
    const details = document.getElementById('cartDetails');

    const itemCount = cart.reduce(function (n, i) { return n + i.qty; }, 0);
    const subtotal = cart.reduce(function (sum, i) { return sum + i.cents * i.qty; }, 0);
    const fee = itemCount ? toCents(BOOKING_FEE) : 0;

    if (list) {
        list.textContent = '';
        cart.forEach(function (item) {
            const row = document.createElement('div');
            row.className = 'cart-item';

            const info = document.createElement('div');
            info.className = 'cart-item-info';
            const nameEl = document.createElement('span');
            nameEl.className = 'cart-item-name';
            nameEl.textContent = item.name;
            const priceEl = document.createElement('span');
            priceEl.className = 'cart-item-price';
            priceEl.textContent = formatRM(item.cents) + ' each';
            info.appendChild(nameEl);
            info.appendChild(priceEl);

            const qty = document.createElement('div');
            qty.className = 'cart-item-qty';
            const qtyNum = document.createElement('span');
            qtyNum.textContent = item.qty;
            qty.appendChild(makeQtyButton('dec', item.name, 'Decrease quantity of', '−'));
            qty.appendChild(qtyNum);
            qty.appendChild(makeQtyButton('inc', item.name, 'Increase quantity of', '+'));

            row.appendChild(info);
            row.appendChild(qty);
            list.appendChild(row);
        });
    }

    if (emptyMsg) emptyMsg.style.display = itemCount ? 'none' : '';
    if (details) details.hidden = itemCount === 0;   // pickup form only shows once there is an order
    if (badge) {
        badge.textContent = itemCount;
        badge.style.display = itemCount ? 'flex' : 'none';
    }

    setText('cartSubtotal', formatRM(subtotal));
    setText('cartFee', formatRM(fee));
    setText('cartTotal', formatRM(subtotal + fee));

    // Order / pay buttons only work when there is something in the cart
    document.querySelectorAll('.cart-btn').forEach(function (btn) {
        btn.disabled = itemCount === 0 || (btn.classList.contains('cart-btn-whatsapp') && !paymentUnlocked);
    });
}

function pulseFab() {
    const fab = document.querySelector('.cart-fab');
    if (fab && fab.animate) {
        fab.animate(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }],
            { duration: 280, easing: 'ease-out' }
        );
    }
}


// ── START UP ────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
    const drawer = document.getElementById('cartDrawer');
    if (drawer) drawer.setAttribute('aria-hidden', 'true');

    // One click listener handles every + and − button in the drawer
    const list = document.getElementById('cartItems');
    if (list) {
        list.addEventListener('click', function (event) {
            const btn = event.target.closest('button[data-action]');
            if (!btn) return;
            changeQty(btn.dataset.name, btn.dataset.action === 'inc' ? 1 : -1);
        });
    }

    // Clear the "please enter your name" message as soon as they start typing
    const nameField = document.getElementById('orderName');
    if (nameField) nameField.addEventListener('input', function () { showHint(''); });

    // Only the topmost dialog owns Escape and the tab sequence.
    document.addEventListener('keydown', function (event) {
        if (event.defaultPrevented || !drawer?.classList.contains('cart-open')) return;
        const confirmation = document.getElementById('confirmOverlay');
        const panel = confirmation && !confirmation.hidden ? confirmation : drawer;
        if (event.key === 'Escape') {
            event.preventDefault();
            if (panel === confirmation) closeConfirmation();
            else closeCart();
            return;
        }
        if (event.key !== 'Tab') return;
        const controls = Array.from(panel.querySelectorAll(
            'button, input, select, textarea, a[href], [tabindex]'
        )).filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
        if (!controls.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!panel.contains(document.activeElement) ||
            document.activeElement === (event.shiftKey ? first : last)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
        }
    });

    renderCart();
    updateOpeningStatus();
});
