// Customer-facing billing identity; separate from the public Finder profile.
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { Button, Card, Text, TextInput } from 'react-native-paper';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config';
import { useAuth } from '../context/AuthContext';
import { makeStyles } from '../theme';

export default function BillingProfileScreen() {
  const styles = useStyles();
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';
  const [name, setName] = useState(user?.businessName || '');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user?.uid || !isOwner) return;
    getDoc(doc(db, 'users', user.uid, 'billingProfile', 'data')).then(snap => {
      if (!snap.exists()) return;
      const data = snap.data();
      setName(data.name || '');
      setEmail(data.email || '');
      setPhone(data.phone || '');
      setAddress(data.address || '');
      setLogoUrl(data.logoUrl || '');
    }).catch(() => Alert.alert('Error', 'Unable to load business billing information.'));
  }, [user?.uid, isOwner]);

  const save = async () => {
    if (!user?.uid || !isOwner) return;
    if (!name.trim()) {
      Alert.alert('Required', 'Enter the company name.');
      return;
    }
    try {
      setSaving(true);
      await setDoc(doc(db, 'users', user.uid, 'billingProfile', 'data'), {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        address: address.trim(),
        logoUrl: logoUrl.trim(),
        updatedAt: new Date().toISOString(),
      });
      Alert.alert('Saved', 'Your business details will appear on new invoices and receipts.');
    } catch {
      Alert.alert('Error', 'Could not save business billing information.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOwner) return <View style={styles.content}><Text>Only the company owner or administrator can edit billing information.</Text></View>;

  return <ScrollView style={styles.container} contentContainerStyle={styles.content}>
    <Card><Card.Content>
      <Text variant="titleLarge" style={styles.heading}>Company information</Text>
      <Text style={styles.note}>This information appears on customer invoices and receipts. Previous documents retain their original business details.</Text>
      <TextInput mode="outlined" label="Company name *" value={name} onChangeText={setName} style={styles.input} />
      <TextInput mode="outlined" label="Business email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" style={styles.input} />
      <TextInput mode="outlined" label="Business phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" style={styles.input} />
      <TextInput mode="outlined" label="Business address" value={address} onChangeText={setAddress} multiline style={styles.input} />
      <TextInput mode="outlined" label="Logo image URL (optional)" value={logoUrl} onChangeText={setLogoUrl} autoCapitalize="none" style={styles.input} />
      <Button mode="contained" icon="content-save" onPress={save} loading={saving} disabled={saving}>Save company information</Button>
    </Card.Content></Card>
  </ScrollView>;
}

const useStyles = makeStyles((Colors) => ({
  container: { flex: 1, backgroundColor: Colors.background },
  content: { padding: 16 },
  heading: { marginBottom: 8 },
  note: { color: Colors.textSecondary, marginBottom: 16 },
  input: { marginBottom: 12 },
}));
