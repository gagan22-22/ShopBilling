import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet, Text, View, TextInput, TouchableOpacity, FlatList, ScrollView,
  SafeAreaView, StatusBar, Alert, Linking, Modal, KeyboardAvoidingView, Platform,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const API_URL = 'https://shopbilling.onrender.com'; // https, no trailing slash
const VERSION_URL =
  'https://raw.githubusercontent.com/gagan22-22/ShopBilling/main/ShopInventory/version.json';
const AUTH_KEY = 'auth_v1';
const LOW_STOCK = 5;
const PAYMENTS = ['Cash', 'UPI', 'Card'];

let TOKEN = '';
let onUnauthorized = () => {};

const api = async (path, method = 'GET', body) => {
  const res = await fetch(API_URL + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && TOKEN) onUnauthorized();
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
};

const isNewer = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] || 0, q = y[i] || 0;
    if (p > q) return true;
    if (p < q) return false;
  }
  return false;
};

const rangeFor = (key) => {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  if (key === 'week') from.setDate(from.getDate() - ((from.getDay() + 6) % 7)); // Monday
  if (key === 'month') from.setDate(1);
  const to = new Date();
  to.setHours(23, 59, 59, 999);
  return { from: from.toISOString(), to: to.toISOString() };
};

const money = (n) => '₹' + (Number(n) || 0).toFixed(2);

// labelled input
const Field = ({ label, style, ...props }) => (
  <View style={[{ marginBottom: 12 }, style]}>
    <Text style={styles.label}>{label}</Text>
    <TextInput style={styles.input} placeholderTextColor="#9ca3af" {...props} />
  </View>
);

// ======================= AUTH SCREEN =======================
function AuthScreen({ onDone }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) return Alert.alert('Missing details', 'Enter email and password.');
    if (mode === 'signup' && !name.trim()) return Alert.alert('Missing name', 'Enter your name.');
    setBusy(true);
    try {
      const data =
        mode === 'signup'
          ? await api('/auth/signup', 'POST', { name: name.trim(), shopName: shopName.trim(), email: email.trim(), password })
          : await api('/auth/login', 'POST', { email: email.trim(), password });
      onDone(data);
    } catch (e) {
      Alert.alert(mode === 'signup' ? 'Sign up failed' : 'Sign in failed', e.message);
    }
    setBusy(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
        <Text style={styles.title}>🏪 Shop Inventory</Text>
        <Text style={styles.subtitle}>{mode === 'login' ? 'Sign in to your shop' : 'Create your shop account'}</Text>

        {mode === 'signup' && (
          <>
            <Field label="Your name" placeholder="e.g. Rahul" value={name} onChangeText={setName} />
            <Field label="Shop name" placeholder="e.g. Rahul General Store" value={shopName} onChangeText={setShopName} />
          </>
        )}
        <Field
          label="Email"
          placeholder="you@example.com"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <Field
          label="Password"
          placeholder="At least 6 characters"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />

        <TouchableOpacity style={[styles.btn, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{mode === 'login' ? 'Sign in' : 'Sign up'}</Text>}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setMode(mode === 'login' ? 'signup' : 'login')} style={{ marginTop: 18 }}>
          <Text style={styles.link}>
            {mode === 'login' ? "New here? Create an account" : 'Already have an account? Sign in'}
          </Text>
        </TouchableOpacity>
        <Text style={styles.hint}>The first sign in can take up to a minute while the server wakes up.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// ======================= MAIN APP =======================
function Shop({ user, setUser, onLogout }) {
  const [tab, setTab] = useState('stock');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // item form
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [fName, setFName] = useState('');
  const [fQty, setFQty] = useState('');
  const [fPrice, setFPrice] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // checkout
  const [cName, setCName] = useState('');
  const [cQty, setCQty] = useState('1');
  const [bill, setBill] = useState([]);
  const [payment, setPayment] = useState('Cash');
  const [customer, setCustomer] = useState('');

  // sales report
  const [range, setRange] = useState('today');
  const [report, setReport] = useState(null);
  const [repLoading, setRepLoading] = useState(false);
  const [openSale, setOpenSale] = useState(null);

  // account
  const [shopEdit, setShopEdit] = useState(user.shopName);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setItems(await api('/items'));
    } catch (e) {
      setError('Could not load stock. Check your internet and tap Retry.');
    }
    setLoading(false);
  }, []);

  const loadReport = useCallback(async () => {
    setRepLoading(true);
    try {
      const { from, to } = rangeFor(range);
      setReport(await api(`/sales?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`));
    } catch (e) {
      Alert.alert('Could not load sales', e.message);
    }
    setRepLoading(false);
  }, [range]);

  useEffect(() => { loadItems(); }, [loadItems]);
  useEffect(() => { if (tab === 'sales') loadReport(); }, [tab, range, loadReport]);

  // ---------- Stock ----------
  const openAdd = () => {
    setEditId(null); setFName(''); setFQty(''); setFPrice('');
    setModalOpen(true);
  };
  const openEdit = (item) => {
    setEditId(item.id); setFName(item.name); setFQty(String(item.qty)); setFPrice(String(item.price));
    setModalOpen(true);
  };

  const saveItem = async () => {
    const name = fName.trim();
    const qty = parseInt(fQty, 10);
    const price = parseFloat(fPrice) || 0;
    if (!name) return Alert.alert('Missing name', 'Please enter the item name.');
    if (isNaN(qty) || qty < 0) return Alert.alert('Wrong quantity', 'Please enter a valid quantity.');
    setSaving(true);
    try {
      if (editId) await api(`/items/${editId}`, 'PUT', { name, qty, price });
      else await api('/items', 'POST', { name, qty, price });
      setModalOpen(false);
      await loadItems();
    } catch (e) {
      Alert.alert('Could not save', e.message);
    }
    setSaving(false);
  };

  const deleteItem = (item) => {
    Alert.alert('Delete item', `Delete "${item.name}" from stock?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          try { await api(`/items/${item.id}`, 'DELETE'); await loadItems(); }
          catch (e) { Alert.alert('Could not delete', e.message); }
        },
      },
    ]);
  };

  const shownItems = items
    .filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const lowCount = items.filter((i) => i.qty <= LOW_STOCK).length;

  // ---------- Checkout ----------
  const suggestions = cName.trim()
    ? items.filter((i) => i.name.toLowerCase().includes(cName.trim().toLowerCase())).slice(0, 5)
    : [];

  const addToBill = () => {
    const name = cName.trim().toLowerCase();
    const qty = parseInt(cQty, 10);
    if (!name) return Alert.alert('Missing name', 'Type the item name.');
    if (isNaN(qty) || qty <= 0) return Alert.alert('Wrong quantity', 'Enter a quantity of 1 or more.');
    const item = items.find((i) => i.name.toLowerCase() === name);
    if (!item) return Alert.alert('Not found', 'This item is not in your stock.');
    const inBill = bill.find((b) => b.id === item.id);
    const already = inBill ? inBill.qty : 0;
    if (qty + already > item.qty) return Alert.alert('Not enough stock', `Only ${item.qty} ${item.name} available.`);
    if (inBill) setBill(bill.map((b) => (b.id === item.id ? { ...b, qty: b.qty + qty } : b)));
    else setBill([...bill, { id: item.id, name: item.name, price: item.price, qty }]);
    setCName(''); setCQty('1');
  };

  const billTotal = bill.reduce((s, b) => s + b.price * b.qty, 0);

  const completeSale = async () => {
    if (bill.length === 0) return Alert.alert('Empty bill', 'Add items to the bill first.');
    try {
      await api('/sale', 'POST', {
        lines: bill.map((b) => ({ id: b.id, qty: b.qty })),
        payment,
        customer,
      });
      Alert.alert('Sale complete ✅', `Total: ${money(billTotal)}\nPaid by: ${payment}`);
      setBill([]); setCustomer(''); setPayment('Cash');
      await loadItems();
    } catch (e) {
      Alert.alert('Sale failed', e.message);
      await loadItems();
    }
  };

  // ---------- Account ----------
  const saveShop = async () => {
    try {
      const data = await api('/auth/shop', 'PUT', { shopName: shopEdit });
      setUser(data.user);
      Alert.alert('Saved', 'Shop name updated.');
    } catch (e) { Alert.alert('Could not save', e.message); }
  };

  const confirmLogout = () =>
    Alert.alert('Sign out', 'Do you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: onLogout },
    ]);

  const TABS = [
    ['stock', 'Stock'], ['checkout', 'Checkout'], ['sales', 'Sales'], ['account', 'Account'],
  ];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <Text style={styles.title}>🏪 {user.shopName}</Text>

      <View style={styles.tabs}>
        {TABS.map(([k, label]) => (
          <TouchableOpacity key={k} style={[styles.tab, tab === k && styles.tabOn]} onPress={() => setTab(k)}>
            <Text style={[styles.tabText, tab === k && styles.tabTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* ---------------- STOCK ---------------- */}
      {tab === 'stock' && (
        loading && items.length === 0 ? (
          <Text style={styles.empty}>Loading... (the first load can take up to a minute)</Text>
        ) : error ? (
          <View>
            <Text style={styles.empty}>{error}</Text>
            <TouchableOpacity style={[styles.btn, { marginTop: 12 }]} onPress={loadItems}>
              <Text style={styles.btnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            {lowCount > 0 && <Text style={styles.warn}>⚠️ {lowCount} item(s) low or out of stock</Text>}
            <View style={[styles.row, { alignItems: 'flex-end' }]}>
              <Field label="Search item" placeholder="Type to search..." value={search} onChangeText={setSearch} style={{ flex: 1, marginBottom: 0 }} />
              <TouchableOpacity style={styles.btn} onPress={openAdd}>
                <Text style={styles.btnText}>+ Add</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={shownItems}
              keyExtractor={(i) => i.id}
              style={{ marginTop: 12 }}
              refreshing={loading}
              onRefresh={loadItems}
              ListEmptyComponent={<Text style={styles.empty}>No items yet. Tap "+ Add" to add your first item.</Text>}
              renderItem={({ item }) => (
                <View style={styles.card}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{item.name}</Text>
                    <Text style={styles.sub}>Price: ₹{item.price}</Text>
                  </View>
                  <View style={styles.qtyBox}>
                    <Text style={[styles.qty, item.qty <= LOW_STOCK && styles.low]}>{item.qty}</Text>
                    <Text style={[styles.sub, item.qty <= LOW_STOCK && styles.low]}>
                      {item.qty === 0 ? 'Out of stock' : item.qty <= LOW_STOCK ? 'Low stock' : 'in stock'}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.smallBtn} onPress={() => openEdit(item)}>
                    <Text style={styles.smallBtnText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.smallBtn, styles.red]} onPress={() => deleteItem(item)}>
                    <Text style={styles.smallBtnText}>Delete</Text>
                  </TouchableOpacity>
                </View>
              )}
            />
          </View>
        )
      )}

      {/* ---------------- CHECKOUT ---------------- */}
      {tab === 'checkout' && (
        <View style={{ flex: 1 }}>
          <Field label="Item name" placeholder="Type item name" value={cName} onChangeText={setCName} style={{ marginBottom: 4 }} />
          {suggestions.length > 0 && (
            <View style={styles.suggestBox}>
              {suggestions.map((s) => (
                <TouchableOpacity key={s.id} onPress={() => setCName(s.name)} style={styles.suggest}>
                  <Text style={styles.suggestText}>{s.name}</Text>
                  <Text style={styles.sub}>{s.qty} left</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          <View style={[styles.row, { alignItems: 'flex-end', marginTop: 8 }]}>
            <Field label="Quantity" placeholder="1" keyboardType="number-pad" value={cQty} onChangeText={setCQty} style={{ flex: 1, marginBottom: 0 }} />
            <TouchableOpacity style={styles.btn} onPress={addToBill}>
              <Text style={styles.btnText}>Add to bill</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.section}>Current bill</Text>
          <FlatList
            data={bill}
            keyExtractor={(b) => b.id}
            ListEmptyComponent={<Text style={styles.empty}>Bill is empty</Text>}
            renderItem={({ item }) => (
              <View style={styles.card}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.sub}>{item.qty} × ₹{item.price}</Text>
                </View>
                <Text style={styles.itemName}>{money(item.qty * item.price)}</Text>
                <TouchableOpacity style={[styles.smallBtn, styles.red]} onPress={() => setBill(bill.filter((b) => b.id !== item.id))}>
                  <Text style={styles.smallBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
            )}
          />

          <Field label="Customer name (optional)" placeholder="e.g. Amit" value={customer} onChangeText={setCustomer} style={{ marginTop: 8, marginBottom: 8 }} />
          <Text style={styles.label}>Payment method</Text>
          <View style={[styles.row, { marginBottom: 10 }]}>
            {PAYMENTS.map((p) => (
              <TouchableOpacity key={p} style={[styles.chip, payment === p && styles.chipOn]} onPress={() => setPayment(p)}>
                <Text style={[styles.chipText, payment === p && styles.chipTextOn]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.totalBar}>
            <Text style={styles.total}>Total: {money(billTotal)}</Text>
            <TouchableOpacity style={[styles.btn, styles.green]} onPress={completeSale}>
              <Text style={styles.btnText}>Complete sale</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* ---------------- SALES REPORT ---------------- */}
      {tab === 'sales' && (
        <View style={{ flex: 1 }}>
          <View style={[styles.row, { marginBottom: 10 }]}>
            {[['today', 'Today'], ['week', 'This week'], ['month', 'This month']].map(([k, l]) => (
              <TouchableOpacity key={k} style={[styles.chip, range === k && styles.chipOn]} onPress={() => setRange(k)}>
                <Text style={[styles.chipText, range === k && styles.chipTextOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {repLoading && !report ? (
            <ActivityIndicator style={{ marginTop: 20 }} />
          ) : report ? (
            <FlatList
              data={report.sales}
              keyExtractor={(s) => s.id}
              refreshing={repLoading}
              onRefresh={loadReport}
              ListHeaderComponent={
                <View>
                  <View style={styles.row}>
                    <View style={[styles.stat, { flex: 2 }]}>
                      <Text style={styles.statLabel}>Total sales</Text>
                      <Text style={styles.statValue}>{money(report.summary.revenue)}</Text>
                    </View>
                    <View style={styles.stat}>
                      <Text style={styles.statLabel}>Bills</Text>
                      <Text style={styles.statValue}>{report.summary.bills}</Text>
                    </View>
                    <View style={styles.stat}>
                      <Text style={styles.statLabel}>Items sold</Text>
                      <Text style={styles.statValue}>{report.summary.itemsSold}</Text>
                    </View>
                  </View>

                  {Object.keys(report.summary.byPayment).length > 0 && (
                    <Text style={[styles.sub, { marginTop: 8 }]}>
                      {Object.entries(report.summary.byPayment).map(([k, v]) => `${k}: ${money(v)}`).join('   •   ')}
                    </Text>
                  )}

                  {report.top.length > 0 && (
                    <>
                      <Text style={styles.section}>Top selling items</Text>
                      {report.top.map((t) => (
                        <View key={t.name} style={styles.topRow}>
                          <Text style={styles.suggestText}>{t.name}</Text>
                          <Text style={styles.sub}>{t.qty} sold • {money(t.amount)}</Text>
                        </View>
                      ))}
                    </>
                  )}
                  <Text style={styles.section}>Bills</Text>
                </View>
              }
              ListEmptyComponent={<Text style={styles.empty}>No sales in this period.</Text>}
              renderItem={({ item: s }) => (
                <TouchableOpacity style={styles.saleCard} onPress={() => setOpenSale(openSale === s.id ? null : s.id)}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.itemName}>{money(s.total)}</Text>
                    <Text style={styles.sub}>{s.payment}</Text>
                  </View>
                  <Text style={styles.sub}>
                    {new Date(s.createdAt).toLocaleString()}
                    {s.customer ? `  •  ${s.customer}` : ''}
                  </Text>
                  {openSale === s.id &&
                    s.lines.map((l, i) => (
                      <Text key={i} style={styles.lineText}>
                        {l.name} — {l.qty} × ₹{l.price} = {money(l.qty * l.price)}
                      </Text>
                    ))}
                </TouchableOpacity>
              )}
            />
          ) : null}
        </View>
      )}

      {/* ---------------- ACCOUNT ---------------- */}
      {tab === 'account' && (
        <ScrollView keyboardShouldPersistTaps="handled">
          <View style={styles.saleCard}>
            <Text style={styles.sub}>Signed in as</Text>
            <Text style={styles.itemName}>{user.name}</Text>
            <Text style={styles.sub}>{user.email}</Text>
          </View>
          <Field label="Shop name" value={shopEdit} onChangeText={setShopEdit} style={{ marginTop: 14 }} />
          <TouchableOpacity style={styles.btn} onPress={saveShop}>
            <Text style={styles.btnText}>Save shop name</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.btn, styles.red, { marginTop: 14 }]} onPress={confirmLogout}>
            <Text style={styles.btnText}>Sign out</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      <Text style={styles.version}>Version {Constants.expoConfig?.version || '1.0.0'}</Text>

      {/* Add / Edit item popup */}
      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{editId ? 'Edit item' : 'Add new item'}</Text>
            <Field label="Item name" placeholder="e.g. Sugar 1kg" value={fName} onChangeText={setFName} />
            <Field label="Quantity in stock" placeholder="e.g. 20" keyboardType="number-pad" value={fQty} onChangeText={setFQty} />
            <Field label="Price per item (₹)" placeholder="e.g. 45" keyboardType="decimal-pad" value={fPrice} onChangeText={setFPrice} />
            <View style={[styles.row, { marginTop: 6 }]}>
              <TouchableOpacity style={[styles.btn, styles.grey, { flex: 1 }]} onPress={() => setModalOpen(false)}>
                <Text style={styles.btnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.btn, { flex: 1 }, saving && { opacity: 0.6 }]} onPress={saveItem} disabled={saving}>
                <Text style={styles.btnText}>{saving ? 'Saving...' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

// ======================= ROOT =======================
export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);

  const logout = useCallback(async () => {
    TOKEN = '';
    setUser(null);
    await AsyncStorage.removeItem(AUTH_KEY).catch(() => {});
  }, []);

  useEffect(() => { onUnauthorized = logout; }, [logout]);

  // restore saved login
  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(AUTH_KEY);
        if (saved) {
          const { token, user: u } = JSON.parse(saved);
          TOKEN = token;
          setUser(u);
        }
      } catch (e) {}
      setBooting(false);
    })();
  }, []);

  // update checker
  useEffect(() => {
    (async () => {
      try {
        const current = Constants.expoConfig?.version || '1.0.0';
        const res = await fetch(`${VERSION_URL}?t=${Date.now()}`);
        const data = await res.json();
        if (data.version && isNewer(data.version, current)) {
          const buttons = [{ text: 'Update now', onPress: () => Linking.openURL(data.downloadUrl) }];
          if (!data.mandatory) buttons.unshift({ text: 'Later', style: 'cancel' });
          Alert.alert(
            'Update available',
            `${data.message || 'A new version is available.'}\n\nCurrent: ${current}\nNew: ${data.version}`,
            buttons,
            { cancelable: !data.mandatory }
          );
        }
      } catch (e) {}
    })();
  }, []);

  const onAuth = async ({ token, user: u }) => {
    TOKEN = token;
    setUser(u);
    await AsyncStorage.setItem(AUTH_KEY, JSON.stringify({ token, user: u })).catch(() => {});
  };

  const updateUser = async (u) => {
    setUser(u);
    await AsyncStorage.setItem(AUTH_KEY, JSON.stringify({ token: TOKEN, user: u })).catch(() => {});
  };

  if (booting) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: 'center' }]}>
        <ActivityIndicator size="large" />
      </SafeAreaView>
    );
  }
  return user ? <Shop user={user} setUser={updateUser} onLogout={logout} /> : <AuthScreen onDone={onAuth} />;
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, paddingTop: 45, backgroundColor: '#f5f6fa' },
  title: { fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 10 },
  subtitle: { textAlign: 'center', color: '#6b7280', marginBottom: 22, fontSize: 15 },
  tabs: { flexDirection: 'row', backgroundColor: '#e5e7eb', borderRadius: 12, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  tabOn: { backgroundColor: '#4f46e5' },
  tabText: { fontSize: 13, fontWeight: '600', color: '#374151' },
  tabTextOn: { color: '#fff' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 5 },
  input: { backgroundColor: '#fff', borderRadius: 10, padding: 12, fontSize: 16, borderWidth: 1, borderColor: '#d1d5db', color: '#111827' },
  btn: { backgroundColor: '#4f46e5', paddingVertical: 13, paddingHorizontal: 18, borderRadius: 10, alignItems: 'center' },
  grey: { backgroundColor: '#6b7280' },
  green: { backgroundColor: '#16a34a' },
  red: { backgroundColor: '#dc2626' },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  link: { color: '#4f46e5', textAlign: 'center', fontSize: 15, fontWeight: '600' },
  hint: { color: '#9ca3af', textAlign: 'center', fontSize: 12, marginTop: 14 },
  warn: { backgroundColor: '#fef3c7', color: '#92400e', padding: 10, borderRadius: 10, marginBottom: 10, fontWeight: '600' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8, elevation: 2 },
  saleCard: { backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, elevation: 2 },
  itemName: { fontSize: 17, fontWeight: '600' },
  sub: { fontSize: 12, color: '#6b7280' },
  lineText: { fontSize: 13, color: '#374151', marginTop: 4 },
  qtyBox: { alignItems: 'center', minWidth: 60 },
  qty: { fontSize: 22, fontWeight: 'bold', color: '#16a34a' },
  low: { color: '#dc2626' },
  smallBtn: { backgroundColor: '#4f46e5', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  smallBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  empty: { textAlign: 'center', color: '#9ca3af', marginTop: 20 },
  section: { fontSize: 18, fontWeight: 'bold', marginTop: 16, marginBottom: 8 },
  suggestBox: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: '#e5e7eb' },
  suggest: { flexDirection: 'row', justifyContent: 'space-between', padding: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  suggestText: { fontSize: 16 },
  chip: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 20, backgroundColor: '#e5e7eb' },
  chipOn: { backgroundColor: '#4f46e5' },
  chipText: { color: '#374151', fontWeight: '600' },
  chipTextOn: { color: '#fff' },
  stat: { flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 12, elevation: 2 },
  statLabel: { fontSize: 12, color: '#6b7280' },
  statValue: { fontSize: 20, fontWeight: 'bold', marginTop: 4 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#fff', padding: 10, borderRadius: 10, marginBottom: 6 },
  totalBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  total: { fontSize: 20, fontWeight: 'bold' },
  version: { textAlign: 'center', color: '#9ca3af', fontSize: 11, marginTop: 6 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#fff', padding: 20, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  modalTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 14 },
});