import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet, Text, View, TextInput, TouchableOpacity, FlatList,
  SafeAreaView, StatusBar, Alert, Linking, Modal, KeyboardAvoidingView, Platform,
} from 'react-native';
import Constants from 'expo-constants';

// ====== CHANGE THESE TWO ======
const API_URL = 'https://shopbilling.onrender.com'; // https, no trailing slash
const API_KEY = '12345Singh';                      // same as API_KEY on Render
// ==============================

const LOW_STOCK = 5;
const VERSION_URL =
  'https://raw.githubusercontent.com/gagan22-22/ShopBilling/main/ShopInventory/version.json';

const api = async (path, method = 'GET', body) => {
  const res = await fetch(API_URL + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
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

export default function App() {
  const [tab, setTab] = useState('stock');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [fName, setFName] = useState('');
  const [fQty, setFQty] = useState('');
  const [fPrice, setFPrice] = useState('');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const [cName, setCName] = useState('');
  const [cQty, setCQty] = useState('1');
  const [bill, setBill] = useState([]);

  const currentVersion = Constants.expoConfig?.version || '1.0.0';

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

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${VERSION_URL}?t=${Date.now()}`);
        const data = await res.json();
        if (data.version && isNewer(data.version, currentVersion)) {
          const buttons = [{ text: 'Update now', onPress: () => Linking.openURL(data.downloadUrl) }];
          if (!data.mandatory) buttons.unshift({ text: 'Later', style: 'cancel' });
          Alert.alert(
            'Update available',
            `${data.message || 'A new version is available.'}\n\nCurrent: ${currentVersion}\nNew: ${data.version}`,
            buttons,
            { cancelable: !data.mandatory }
          );
        }
      } catch (e) {}
    })();
  }, []);

  // ---------- Stock ----------
  const openAdd = () => {
    setEditId(null); setFName(''); setFQty(''); setFPrice('');
    setModalOpen(true);
  };

  const openEdit = (item) => {
    setEditId(item.id);
    setFName(item.name);
    setFQty(String(item.qty));
    setFPrice(String(item.price));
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
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/items/${item.id}`, 'DELETE');
            await loadItems();
          } catch (e) {
            Alert.alert('Could not delete', e.message);
          }
        },
      },
    ]);
  };

  const shownItems = items
    .filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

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
    const alreadyQty = inBill ? inBill.qty : 0;
    if (qty + alreadyQty > item.qty) {
      return Alert.alert('Not enough stock', `Only ${item.qty} ${item.name} available.`);
    }

    if (inBill) {
      setBill(bill.map((b) => (b.id === item.id ? { ...b, qty: b.qty + qty } : b)));
    } else {
      setBill([...bill, { id: item.id, name: item.name, price: item.price, qty }]);
    }
    setCName(''); setCQty('1');
  };

  const billTotal = bill.reduce((sum, b) => sum + b.price * b.qty, 0);

  const completeSale = async () => {
    if (bill.length === 0) return Alert.alert('Empty bill', 'Add items to the bill first.');
    try {
      await api('/sale', 'POST', { lines: bill.map((b) => ({ id: b.id, qty: b.qty })) });
      Alert.alert('Sale complete ✅', `Total: ₹${billTotal.toFixed(2)}\nStock updated.`);
      setBill([]);
      await loadItems();
    } catch (e) {
      Alert.alert('Sale failed', e.message);
      await loadItems();
    }
  };

  // ---------- UI ----------
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <Text style={styles.title}>🏪 My Shop</Text>

      <View style={styles.tabs}>
        <TouchableOpacity style={[styles.tab, tab === 'stock' && styles.tabOn]} onPress={() => setTab('stock')}>
          <Text style={[styles.tabText, tab === 'stock' && styles.tabTextOn]}>Stock</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.tab, tab === 'checkout' && styles.tabOn]} onPress={() => setTab('checkout')}>
          <Text style={[styles.tabText, tab === 'checkout' && styles.tabTextOn]}>Checkout</Text>
        </TouchableOpacity>
      </View>

      {loading && items.length === 0 ? (
        <Text style={styles.empty}>Loading... (the first load can take up to a minute)</Text>
      ) : error ? (
        <View>
          <Text style={styles.empty}>{error}</Text>
          <TouchableOpacity style={[styles.btn, { marginTop: 12 }]} onPress={loadItems}>
            <Text style={styles.btnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : tab === 'stock' ? (
        <View style={{ flex: 1 }}>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Search item..."
              value={search}
              onChangeText={setSearch}
            />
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
                  <Text style={styles.sub}>₹{item.price}</Text>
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
      ) : (
        <View style={{ flex: 1 }}>
          <TextInput
            style={styles.input}
            placeholder="Item name"
            value={cName}
            onChangeText={setCName}
          />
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
          <View style={[styles.row, { marginTop: 10 }]}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Quantity"
              keyboardType="number-pad"
              value={cQty}
              onChangeText={setCQty}
            />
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
                <Text style={styles.itemName}>₹{(item.qty * item.price).toFixed(2)}</Text>
                <TouchableOpacity
                  style={[styles.smallBtn, styles.red]}
                  onPress={() => setBill(bill.filter((b) => b.id !== item.id))}
                >
                  <Text style={styles.smallBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
            )}
          />

          <View style={styles.totalBar}>
            <Text style={styles.total}>Total: ₹{billTotal.toFixed(2)}</Text>
            <TouchableOpacity style={[styles.btn, styles.green]} onPress={completeSale}>
              <Text style={styles.btnText}>Complete sale</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Text style={styles.version}>Version {currentVersion}</Text>

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>{editId ? 'Edit item' : 'Add new item'}</Text>
            <TextInput style={styles.input} placeholder="Item name" value={fName} onChangeText={setFName} />
            <TextInput
              style={[styles.input, { marginTop: 10 }]}
              placeholder="Quantity in stock"
              keyboardType="number-pad"
              value={fQty}
              onChangeText={setFQty}
            />
            <TextInput
              style={[styles.input, { marginTop: 10 }]}
              placeholder="Price per item (₹)"
              keyboardType="decimal-pad"
              value={fPrice}
              onChangeText={setFPrice}
            />
            <View style={[styles.row, { marginTop: 16 }]}>
              <TouchableOpacity style={[styles.btn, styles.grey, { flex: 1 }]} onPress={() => setModalOpen(false)}>
                <Text style={styles.btnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { flex: 1 }, saving && { opacity: 0.6 }]}
                onPress={saveItem}
                disabled={saving}
              >
                <Text style={styles.btnText}>{saving ? 'Saving...' : 'Save'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, paddingTop: 45, backgroundColor: '#f5f6fa' },
  title: { fontSize: 26, fontWeight: 'bold', textAlign: 'center', marginBottom: 12 },
  tabs: { flexDirection: 'row', backgroundColor: '#e5e7eb', borderRadius: 12, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabOn: { backgroundColor: '#4f46e5' },
  tabText: { fontSize: 16, fontWeight: '600', color: '#374151' },
  tabTextOn: { color: '#fff' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  input: { backgroundColor: '#fff', borderRadius: 10, padding: 12, fontSize: 16, borderWidth: 1, borderColor: '#e5e7eb' },
  btn: { backgroundColor: '#4f46e5', paddingVertical: 12, paddingHorizontal: 18, borderRadius: 10, alignItems: 'center' },
  grey: { backgroundColor: '#6b7280' },
  green: { backgroundColor: '#16a34a' },
  red: { backgroundColor: '#dc2626' },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8, elevation: 2 },
  itemName: { fontSize: 17, fontWeight: '600' },
  sub: { fontSize: 12, color: '#6b7280' },
  qtyBox: { alignItems: 'center', minWidth: 60 },
  qty: { fontSize: 22, fontWeight: 'bold', color: '#16a34a' },
  low: { color: '#dc2626' },
  smallBtn: { backgroundColor: '#4f46e5', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  smallBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  empty: { textAlign: 'center', color: '#9ca3af', marginTop: 20 },
  section: { fontSize: 18, fontWeight: 'bold', marginTop: 16, marginBottom: 8 },
  suggestBox: { backgroundColor: '#fff', borderRadius: 10, marginTop: 4, borderWidth: 1, borderColor: '#e5e7eb' },
  suggest: { flexDirection: 'row', justifyContent: 'space-between', padding: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  suggestText: { fontSize: 16 },
  totalBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#e5e7eb' },
  total: { fontSize: 20, fontWeight: 'bold' },
  version: { textAlign: 'center', color: '#9ca3af', fontSize: 11, marginTop: 6 },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modal: { backgroundColor: '#fff', padding: 20, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  modalTitle: { fontSize: 20, fontWeight: 'bold', marginBottom: 14 },
});