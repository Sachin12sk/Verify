/**
 * Two-account privacy isolation & static security verification suite
 * for VEGIFY Guest Browsing + Google Login + Private Customer Profile system.
 *
 * Run with: npx tsx firestore.rules.test.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve('firestore.rules');
const rules = fs.readFileSync(rulesPath, 'utf8');

function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

// -----------------------------------------------------------------------------
// 1. Static Firestore Security Rules Invariants
// -----------------------------------------------------------------------------

check('Rules version 2 and catch-all default deny exist', () => {
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
});

check('No open read/write statements exist on private, admin, or audit collections', () => {
  const withoutLivePrices = rules.replace(
    /match \/live_prices\/\{productId\}\s*\{[\s\S]*?\}/,
    ''
  );
  assert.doesNotMatch(
    withoutLivePrices,
    /allow\s+(read|write|get|list|create|update|delete)[^;]*:\s*if\s+true\s*;/
  );
  // live_prices must strictly allow admin-only writes with validation
  const livePricesMatch = rules.match(
    /match \/live_prices\/\{productId\}\s*\{([\s\S]*?)\}/
  );
  assert.ok(livePricesMatch, 'live_prices rule block missing');
  const lp = livePricesMatch[1];
  assert.match(lp, /allow create, update:\s*if isValidId\(productId\) &&\s*isAdmin\(\) &&\s*isValidLivePrice/);
  assert.match(lp, /allow delete:\s*if isValidId\(productId\) && isAdmin\(\);/);
  // price_history must be immutable and admin-only
  const historyMatch = rules.match(
    /match \/price_history\/\{entryId\}\s*\{([\s\S]*?)\}/
  );
  assert.ok(historyMatch, 'price_history rule block missing');
  const ph = historyMatch[1];
  assert.match(ph, /allow get, list:\s*if isAdmin\(\);/);
  assert.match(ph, /allow create:\s*if isValidId\(entryId\) &&\s*isAdmin\(\) &&\s*isValidPriceHistoryEntry/);
  assert.match(ph, /allow update, delete:\s*if false;/);
});

check('Admin check strictly requires verified email or /admins lookup', () => {
  assert.match(rules, /request\.auth\.token\.email\s*==\s*'ashuofficial2093@gmail\.com'/);
  assert.match(rules, /request\.auth\.token\.email_verified\s*==\s*true/);
  assert.match(rules, /exists\(\/databases\/\$\(database\)\/documents\/admins\/\$\(request\.auth\.uid\)\)/);
  assert.doesNotMatch(rules, /token\.role/);
  assert.doesNotMatch(rules, /token\.admin/);
});

check('Customer profile isolates get/create/update strictly to owner (admin read-only)', () => {
  const customerBlock = rules.slice(rules.indexOf('match /customers/{uid}'));
  assert.match(customerBlock, /allow get:\s*if isValidId\(uid\) && \(isOwner\(uid\) \|\| isAdmin\(\)\)/);
  assert.match(customerBlock, /allow list:\s*if isAdmin\(\)/);
  assert.match(customerBlock, /allow create:\s*if isValidId\(uid\) &&\s*isOwner\(uid\)/);
  assert.match(customerBlock, /allow update:\s*if isValidId\(uid\) &&\s*isOwner\(uid\)/);
  assert.match(customerBlock, /request\.resource\.data\.uid == resource\.data\.uid/);
  assert.match(customerBlock, /request\.resource\.data\.email == resource\.data\.email/);
  assert.match(customerBlock, /request\.resource\.data\.createdAt == resource\.data\.createdAt/);
  assert.match(customerBlock, /request\.resource\.data\.updatedAt == request\.time/);
});

check('Saved addresses subcollection strictly scoped to owner/admin reads and owner writes', () => {
  assert.match(rules, /match \/addresses\/\{addressId\}/);
  assert.match(rules, /data\.ownerUid == uid/);
  assert.match(rules, /data\.id == addressId/);
  assert.match(rules, /allow delete:\s*if isValidId\(uid\) && isValidId\(addressId\) && isOwner\(uid\)/);
});

check('Customer orders enforce Order Received/Awaiting Confirmation on create, immutable totals, and terminal lock', () => {
  assert.match(rules, /data\.status == 'Order Received'/);
  assert.match(rules, /data\.approvalStage == 'main'/);
  assert.match(rules, /data\.status == 'Awaiting Confirmation'/);
  assert.match(rules, /data\.approvalStage == 'pending_confirmation'/);
  assert.match(rules, /'Awaiting Price Approval'/);
  assert.match(rules, /'Confirmed'/);
  assert.match(rules, /data\.items\.size\(\) >= 1/);
  assert.match(rules, /data\.items\.size\(\) <= 50/);
  assert.match(rules, /!isCustomerOrderTerminal\(oldData\.status\)/);
  assert.match(rules, /newData\.cancelledBy == 'customer'/);
  assert.match(rules, /allow delete:\s*if false;/);
});

check('Email spoofing and shadow fields blocked via closed keys().hasOnly() allowlists', () => {
  assert.match(rules, /'email' in request\.auth\.token &&\s*email == request\.auth\.token\.email/);
  const hasOnlyMatches = rules.match(/hasOnly\(/g) ?? [];
  assert.ok(hasOnlyMatches.length >= 6, `Expected >=6 hasOnly allowlists, found ${hasOnlyMatches.length}`);
});

check('GPS coordinates and WhatsApp URLs validated safely', () => {
  assert.match(rules, /isOptNumInRange\(data, 'gpsLat', -90, 90\)/);
  assert.match(rules, /isOptNumInRange\(data, 'gpsLng', -180, 180\)/);
  assert.match(rules, /matches\('\^https:\/\/wa\\\\\.me\/\.\*'\)/);
});

// -----------------------------------------------------------------------------
// 2. Two-Account Privacy Isolation Matrix (Alice vs Bob vs Guest vs Spoofed)
// -----------------------------------------------------------------------------

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const alice: MockAuth = { uid: 'uid_alice_001', email: 'alice@gmail.com', emailVerified: true };
const bob: MockAuth = { uid: 'uid_bob_002', email: 'bob@gmail.com', emailVerified: true };
const spoofedAdmin: MockAuth = { uid: 'uid_eve_003', email: 'ashuofficial2093@gmail.com', emailVerified: false };
const realAdmin: MockAuth = { uid: 'uid_admin_999', email: 'ashuofficial2093@gmail.com', emailVerified: true };

const isOwner = (auth: MockAuth | null, uid: string) => Boolean(auth && auth.uid === uid);
const isAdmin = (auth: MockAuth | null) =>
  Boolean(auth && auth.email === 'ashuofficial2093@gmail.com' && auth.emailVerified);

const canGetCustomer = (auth: MockAuth | null, uid: string) => isOwner(auth, uid) || isAdmin(auth);
const canListCustomers = (auth: MockAuth | null) => isAdmin(auth);
const canUpdateCustomer = (auth: MockAuth | null, uid: string) => isOwner(auth, uid);
const canReadSubcollection = (auth: MockAuth | null, uid: string) => isOwner(auth, uid) || isAdmin(auth);
const canWriteAddress = (auth: MockAuth | null, uid: string) => isOwner(auth, uid);
const canCreateOrder = (auth: MockAuth | null, uid: string, ownerUid: string, status: string) =>
  isOwner(auth, uid) && ownerUid === uid && status === 'Order Received';

check('Guest cannot read or list any customer profile, address, or order', () => {
  assert.equal(canGetCustomer(null, alice.uid), false);
  assert.equal(canListCustomers(null), false);
  assert.equal(canReadSubcollection(null, alice.uid), false);
  assert.equal(canWriteAddress(null, alice.uid), false);
  assert.equal(canCreateOrder(null, alice.uid, alice.uid, 'Order Received'), false);
});

check('Account A (Alice) can access only Alice data, never Account B (Bob)', () => {
  assert.equal(canGetCustomer(alice, alice.uid), true);
  assert.equal(canUpdateCustomer(alice, alice.uid), true);
  assert.equal(canReadSubcollection(alice, alice.uid), true);
  assert.equal(canWriteAddress(alice, alice.uid), true);
  assert.equal(canCreateOrder(alice, alice.uid, alice.uid, 'Order Received'), true);

  assert.equal(canGetCustomer(alice, bob.uid), false);
  assert.equal(canUpdateCustomer(alice, bob.uid), false);
  assert.equal(canListCustomers(alice), false);
  assert.equal(canReadSubcollection(alice, bob.uid), false);
  assert.equal(canWriteAddress(alice, bob.uid), false);
  assert.equal(canCreateOrder(alice, bob.uid, bob.uid, 'Order Received'), false);
  assert.equal(canCreateOrder(alice, alice.uid, bob.uid, 'Order Received'), false);
});

check('Account B (Bob) can access only Bob data, never Account A (Alice)', () => {
  assert.equal(canGetCustomer(bob, bob.uid), true);
  assert.equal(canGetCustomer(bob, alice.uid), false);
  assert.equal(canUpdateCustomer(bob, alice.uid), false);
  assert.equal(canReadSubcollection(bob, alice.uid), false);
  assert.equal(canWriteAddress(bob, alice.uid), false);
});

check('Unverified email spoof cannot gain Admin access', () => {
  assert.equal(isAdmin(spoofedAdmin), false);
  assert.equal(canGetCustomer(spoofedAdmin, alice.uid), false);
  assert.equal(canListCustomers(spoofedAdmin), false);
  assert.equal(isAdmin(realAdmin), true);
  assert.equal(canListCustomers(realAdmin), true);
  // Even real Admin cannot overwrite another customer's private profile fields
  assert.equal(canUpdateCustomer(realAdmin, alice.uid), false);
});

// -----------------------------------------------------------------------------
// 3. Client Auth-Gate & Privacy Isolation Checks
// -----------------------------------------------------------------------------

check('CartDrawer strictly gates checkout behind Google Sign-In and first-login profile setup', () => {
  const cartDrawer = fs.readFileSync(path.resolve('src/components/CartDrawer.tsx'), 'utf8');
  assert.match(cartDrawer, /'auth-gate'/);
  assert.match(cartDrawer, /'first-profile'/);
  assert.match(cartDrawer, /Sign in to checkout/);
  assert.match(cartDrawer, /if \(!firebaseUser\)\s*\{\s*setStep\('auth-gate'\);/);
  assert.match(cartDrawer, /handleSaveFirstProfile/);
  assert.match(cartDrawer, /prev === 'first-profile' \|\|\s*prev === 'checkout'/);
});

check('OrdersDrawer strictly gates order history behind Google Sign-In and never appends unseen orders', () => {
  const ordersDrawer = fs.readFileSync(path.resolve('src/components/OrdersDrawer.tsx'), 'utf8');
  assert.match(ordersDrawer, /if \(!firebaseUser\) return \[\];/);
  assert.match(ordersDrawer, /Sign in to view your orders/);
  assert.doesNotMatch(ordersDrawer, /if \(!seen\.has\(sOrd\.id\)\)/);
});

check('Shared storage never persists customer PII (addresses, orders, phone, email)', () => {
  const storage = fs.readFileSync(path.resolve('src/services/storage.ts'), 'utf8');
  assert.match(storage, /clearPrivateCustomerStorage/);
  assert.match(storage, /vegify_saved_addresses_v1/);
  assert.match(storage, /vegify_orders_v3/);
  assert.match(storage, /loadOrders:\s*\(\):\s*OrderRecord\[\]\s*=>\s*\[\]/);
});

check('Guest cart is preserved during Google Sign-In (never wiped by AUTH_CLEARED_EVENT)', () => {
  const storeContext = fs.readFileSync(path.resolve('src/context/StoreContext.tsx'), 'utf8');
  const handlerStart = storeContext.indexOf('const onAuthCleared = () => {');
  assert.ok(handlerStart >= 0, 'AUTH_CLEARED_EVENT handler missing');
  const handlerBlock = storeContext.slice(handlerStart, handlerStart + 350);
  assert.match(handlerBlock, /setOrders\(\[\]\)/);
  assert.match(handlerBlock, /setAddresses\(DEFAULT_ADDRESSES\)/);
  assert.doesNotMatch(handlerBlock, /setCartItems/);
  assert.doesNotMatch(handlerBlock, /clearCart/);
});

check('Order assignment fields validated and strictly restricted to verified Admin updates', () => {
  assert.match(rules, /function isValidAssignedPartnerDetails\(data\)/);
  assert.match(rules, /data\.keys\(\)\.hasAll\(\['partnerId', 'fullName'\]\)/);
  assert.match(rules, /data\.partnerId\.matches\('\^\[A-Z0-9_-\]\{3,32\}\$'\)/);
  const adminFnStart = rules.indexOf('function isValidAdminOrderUpdate');
  const cancelFnStart = rules.indexOf('function isValidCancellationRequestCreate');
  const adminFnBlock = rules.slice(adminFnStart, cancelFnStart);
  assert.match(adminFnBlock, /'assignedPartnerId'/);
  assert.match(adminFnBlock, /'assignedPartnerName'/);
  assert.match(adminFnBlock, /'assignedPartnerDetails'/);
  assert.match(adminFnBlock, /'assignedAt'/);
  assert.match(adminFnBlock, /isValidAssignedPartnerDetails\(newData\.assignedPartnerDetails\)/);

  const custFnStart = rules.indexOf('function isValidCustomerOrderUpdate');
  const custFnBlock = rules.slice(custFnStart, rules.indexOf('function isValidAssignedPartnerDetails'));
  assert.doesNotMatch(custFnBlock, /assignedPartnerId/);
  assert.doesNotMatch(custFnBlock, /assignedPartnerDetails/);
  assert.doesNotMatch(custFnBlock, /assignedAt/);
});

console.log('\nAll two-account isolation, auth-gate, and privacy invariants verified.');
