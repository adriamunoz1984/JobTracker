import { chooseMapApp } from '../utils/openMap';
// src/screens/InvoiceDetailScreen.tsx
import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, Alert } from 'react-native';
import { 
  Card, 
  Text, 
  Button, 
  Divider,
  Chip,
  SegmentedButtons,
  TextInput
} from 'react-native-paper';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useAuth } from '../context/AuthContext';
import { Invoice, InvoiceLineItem } from '../types';
import { format } from 'date-fns';
import { LinearGradient } from 'expo-linear-gradient';
import { 
  doc, 
  updateDoc, 
  deleteDoc,
  getFirestore,
  addDoc,
  collection,
  runTransaction,
} from 'firebase/firestore';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { nameExportedPdf } from '../utils/exportFileName';
import { Spacing, BorderRadius, Shadows } from '../theme/colors';
import { useAppTheme, makeStyles } from '../theme';
import InvoicePaperPreview from '../components/InvoicePaperPreview';
import { buildConcretePumpInvoiceHtml } from '../utils/invoiceTemplate';

const db = getFirestore();

export default function InvoiceDetailScreen() {
  const { colors: Colors, gradients } = useAppTheme();
  const styles = useStyles();
  const navigation = useNavigation();
  const route = useRoute();
  const { invoice: initialInvoice } = route.params as { invoice: Invoice };
  const { user } = useAuth();
  
  const [isEditMode, setIsEditMode] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  
  // Edit state
  const [clientName, setClientName] = useState(initialInvoice.clientName);
  const [clientEmail, setClientEmail] = useState(initialInvoice.clientEmail || '');
  const [clientPhone, setClientPhone] = useState(initialInvoice.clientPhone || '');
  const [clientAddress, setClientAddress] = useState(initialInvoice.clientAddress || '');
  const [dueDate, setDueDate] = useState(initialInvoice.dueDate);
  const [paymentDate, setPaymentDate] = useState(initialInvoice.paymentDate || initialInvoice.paidDate?.slice(0, 10) || format(new Date(), 'yyyy-MM-dd'));
  const [paymentMethod, setPaymentMethod] = useState(initialInvoice.paymentMethod || '');
  const [paymentAmount, setPaymentAmount] = useState('');
  const isReceipt = initialInvoice.documentType === 'receipt';
  const [terms, setTerms] = useState(initialInvoice.terms || '');
  const [notes, setNotes] = useState(initialInvoice.notes || '');
  const [lineItems, setLineItems] = useState<InvoiceLineItem[]>(initialInvoice.lineItems);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid': return Colors.success;
      case 'sent': return Colors.info;
      case 'partial': return Colors.info;
      case 'overdue': return Colors.error;
      default: return Colors.textSecondary;
    }
  };

  const calculateTotals = (items: InvoiceLineItem[]) => {
    const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
    const tax = Number(initialInvoice.tax || 0);
    return {
      subtotal,
      total: subtotal + tax,
    };
  };

  const buildCurrentInvoice = (): Invoice => {
    const { subtotal, total } = calculateTotals(lineItems);
    return {
      ...initialInvoice,
      clientName: clientName.trim(),
      clientEmail: clientEmail.trim() || undefined,
      clientPhone: clientPhone.trim() || undefined,
      clientAddress: clientAddress.trim() || undefined,
      dueDate,
      ...(isReceipt ? { paymentDate, paidDate: paymentDate, paymentMethod, amountPaid: total } : {}),
      terms: terms.trim() || undefined,
      notes: notes.trim() || undefined,
      lineItems,
      subtotal,
      total,
      issuerName: initialInvoice.issuerName || user?.displayName || 'Concrete Pumping',
      issuerEmail: initialInvoice.issuerEmail || user?.email || '',
    };
  };

  const handleSaveEdit = async () => {
    try {
      setIsUpdating(true);
      
      const editedInvoice = buildCurrentInvoice();
      const renderedHtml = buildConcretePumpInvoiceHtml(
        editedInvoice,
        editedInvoice.issuerName,
        editedInvoice.issuerEmail
      );
      
      const invoiceRef = doc(db, 'invoices', initialInvoice.id);
      await updateDoc(invoiceRef, {
        clientName: editedInvoice.clientName,
        clientEmail: editedInvoice.clientEmail || '',
        clientPhone: editedInvoice.clientPhone || '',
        clientAddress: editedInvoice.clientAddress || '',
        dueDate: editedInvoice.dueDate,
        ...(isReceipt ? { paymentDate, paidDate: paymentDate, paymentMethod, amountPaid: editedInvoice.total } : {}),
        terms: editedInvoice.terms || '',
        notes: editedInvoice.notes || '',
        lineItems: editedInvoice.lineItems,
        subtotal: editedInvoice.subtotal,
        total: editedInvoice.total,
        renderedHtml,
        updatedAt: new Date().toISOString(),
      });
      
      Alert.alert('Success', 'Invoice updated');
      setIsEditMode(false);
      navigation.goBack();
    } catch (error) {
      console.error('Error updating invoice:', error);
      Alert.alert('Error', 'Failed to update invoice');
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCancelEdit = () => {
    // Reset to original values
    setClientName(initialInvoice.clientName);
    setClientEmail(initialInvoice.clientEmail || '');
    setClientPhone(initialInvoice.clientPhone || '');
    setClientAddress(initialInvoice.clientAddress || '');
    setDueDate(initialInvoice.dueDate);
    setPaymentDate(initialInvoice.paymentDate || initialInvoice.paidDate?.slice(0, 10) || format(new Date(), 'yyyy-MM-dd'));
    setPaymentMethod(initialInvoice.paymentMethod || '');
    setTerms(initialInvoice.terms || '');
    setNotes(initialInvoice.notes || '');
    setLineItems(initialInvoice.lineItems);
    setIsEditMode(false);
  };

  const updateLineItem = (index: number, field: string, value: any) => {
    const updatedItems = [...lineItems];
    if (field === 'amount') {
      updatedItems[index] = {
        ...updatedItems[index],
        amount: parseFloat(value) || 0,
      };
    } else if (field === 'description') {
      updatedItems[index] = {
        ...updatedItems[index],
        description: value,
      };
    }
    setLineItems(updatedItems);
  };

  const updateStatus = async (newStatus: 'draft' | 'sent' | 'paid' | 'overdue') => {
    try {
      setIsUpdating(true);
      const invoiceRef = doc(db, 'invoices', initialInvoice.id);
      
      const updateData: any = { status: newStatus };
      
      if (newStatus === 'sent' && !initialInvoice.sentDate) {
        updateData.sentDate = new Date().toISOString();
      }
      if (newStatus === 'paid') {
        updateData.amountPaid = initialInvoice.total;
        if (!initialInvoice.paidDate) updateData.paidDate = new Date().toISOString();
      }
      
      await updateDoc(invoiceRef, updateData);
      
      if (newStatus === 'paid') {
        Alert.alert('Invoice Paid', 'Create a receipt for your customer?', [
          { text: 'Later', onPress: () => navigation.goBack() },
          { text: 'Create Receipt', onPress: () => handleCreateReceipt() },
        ]);
      } else {
        Alert.alert('Success', `Invoice marked as ${newStatus}`);
        navigation.goBack();
      }
    } catch (error) {
      console.error('Error updating status:', error);
      Alert.alert('Error', 'Failed to update invoice status');
    } finally {
      setIsUpdating(false);
    }
  };

  // Record additional confirmed customer payment, never a negative balance.
  const handleRecordPayment = async () => {
    if (isUpdating) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert('Invalid Payment', 'Enter the amount actually received.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      Alert.alert('Invalid Date', 'Enter the payment date as YYYY-MM-DD.');
      return;
    }
    try {
      setIsUpdating(true);
      const invoiceRef = doc(db, 'invoices', initialInvoice.id);
      const fullyPaid = await runTransaction(db, async transaction => {
        const snap = await transaction.get(invoiceRef);
        if (!snap.exists()) throw new Error('Invoice no longer exists');
        const current = snap.data() as Invoice;
        if (current.documentType === 'receipt') throw new Error('Cannot add a payment to a receipt');
        const previous = Number(current.amountPaid || 0);
        const remaining = Math.max(0, Number(current.total) - previous);
        if (amount > remaining + 0.005) throw new Error('Payment exceeds the remaining balance');
        const nextPaid = Math.min(Number(current.total), previous + amount);
        const full = nextPaid >= Number(current.total) - 0.005;
        transaction.update(invoiceRef, {
          amountPaid: nextPaid,
          payments: [...(current.payments || []), { amount, date: paymentDate, method: paymentMethod.trim() }],
          paidDate: paymentDate,
          paymentMethod: paymentMethod.trim(),
          status: full ? 'paid' : 'partial',
          updatedAt: new Date().toISOString(),
        });
        return full;
      });
      if (fullyPaid) {
        Alert.alert('Paid in Full', 'Create a receipt for this paid invoice?', [
          { text: 'Later', onPress: () => navigation.goBack() },
          { text: 'Create Receipt', onPress: () => handleCreateReceipt() },
        ]);
      } else {
        Alert.alert('Payment Saved', 'The remaining balance is still due.', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      }
    } catch (error) {
      Alert.alert('Payment Not Saved', (error as Error).message);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCreateReceipt = async () => {
    if (isUpdating) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      Alert.alert('Invalid Date', 'Enter the payment date as YYYY-MM-DD.');
      return;
    }
    try {
      setIsUpdating(true);
      const originalRef = doc(db, 'invoices', initialInvoice.id);
      const receiptRef = doc(db, 'invoices', 'receipt-' + initialInvoice.id);
      await runTransaction(db, async transaction => {
        const originalSnap = await transaction.get(originalRef);
        const receiptSnap = await transaction.get(receiptRef);
        if (!originalSnap.exists()) throw new Error('Invoice no longer exists');
        if (receiptSnap.exists()) throw new Error('A receipt already exists for this invoice');
        const original = originalSnap.data() as Invoice;
        if (original.documentType === 'receipt') throw new Error('This document is already a receipt');
        if (original.status !== 'paid') throw new Error('A receipt requires a fully paid invoice');
        const receipt: any = {
        ...original,
        documentType: 'receipt',
        sourceInvoiceId: initialInvoice.id,
        paymentDate,
        paidDate: paymentDate,
        paymentMethod: paymentMethod.trim(),
        amountPaid: original.total,
        status: 'paid',
        createdAt: new Date().toISOString(),
        createdBy: user?.uid || original.createdBy,
        invoiceNumber: 'RCPT-' + original.invoiceNumber,
      };
      delete receipt.id;
      delete receipt.renderedHtml;
      receipt.renderedHtml = buildConcretePumpInvoiceHtml(receipt, receipt.issuerName, receipt.issuerEmail);
        transaction.set(receiptRef, receipt);
      });
      // The invoice remains a separate historical bill; the receipt is saved once.
      Alert.alert('Receipt Created', 'The paid receipt was saved separately. The original invoice is preserved.');
      navigation.goBack();
    } catch (error) {
      console.error('Error creating receipt:', error);
      Alert.alert('Error', 'Could not create receipt. ' + (error as Error).message);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete Invoice?',
      `Delete invoice ${initialInvoice.invoiceNumber}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsDeleting(true);
              const invoiceRef = doc(db, 'invoices', initialInvoice.id);
              await deleteDoc(invoiceRef);
              Alert.alert('Success', 'Invoice deleted');
              navigation.goBack();
            } catch (error) {
              console.error('Error deleting invoice:', error);
              Alert.alert('Error', 'Failed to delete invoice');
            } finally {
              setIsDeleting(false);
            }
          }
        }
      ]
    );
  };

  const generatePDF = async () => {
    const invoiceForRender = buildCurrentInvoice();
    const htmlContent =
      !isEditMode && initialInvoice.renderedHtml
        ? initialInvoice.renderedHtml
        : buildConcretePumpInvoiceHtml(
            invoiceForRender,
            invoiceForRender.issuerName,
            invoiceForRender.issuerEmail
          );

    const { uri } = await Print.printToFileAsync({ html: htmlContent });
    return nameExportedPdf(uri, `${isReceipt ? 'Receipt' : 'Invoice'}-${invoiceForRender.invoiceNumber || 'Draft'}`);
  };

  const handleViewPDF = async () => {
    try {
      const pdfUri = await generatePDF();
      await Sharing.shareAsync(pdfUri, {
        mimeType: 'application/pdf',
        dialogTitle: `Invoice ${initialInvoice.invoiceNumber}`,
      });
    } catch (error) {
      console.error('Error generating PDF:', error);
      Alert.alert('Error', 'Failed to generate PDF');
    }
  };

  const handleSend = async () => {
    try {
      const pdfUri = await generatePDF();
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(pdfUri, {
          mimeType: 'application/pdf',
          dialogTitle: `Send Invoice ${initialInvoice.invoiceNumber}`,
        });
        // Closing the share menu does not prove that the invoice was sent.
        // Leave status changes to the explicit Sent control.
      }
    } catch (error) {
      console.error('Error sending invoice:', error);
      Alert.alert('Error', 'Failed to send invoice');
    }
  };

  const { subtotal, total } = calculateTotals(lineItems);

  return (
    <ScrollView style={styles.container}>
      <LinearGradient
        colors={gradients.primary}
        style={styles.header}
      >
        <Text style={styles.headerTitle}>🧾 {isReceipt ? 'Receipt' : 'Invoice'} {initialInvoice.invoiceNumber}</Text>
        <Chip 
          mode="flat" 
          style={[styles.statusChip, { backgroundColor: getStatusColor(initialInvoice.status) + '30' }]}
          textStyle={{ color: getStatusColor(initialInvoice.status), fontWeight: 'bold' }}
        >
          {initialInvoice.status.toUpperCase()}
        </Chip>
      </LinearGradient>

      <View style={styles.content}>
        {!isEditMode && (
          <>
            <Text variant="titleMedium" style={styles.previewTitle}>Stored Invoice Copy</Text>
            <Text style={styles.previewSubtitle}>
              This is the saved {isReceipt ? 'receipt' : 'invoice'} layout used for the client copy.
            </Text>
            <InvoicePaperPreview
              invoice={initialInvoice}
              fallbackIssuerName={user?.displayName || 'Concrete Pumping'}
              fallbackIssuerEmail={user?.email || ''}
            />
          </>
        )}

        {isEditMode && (
          <>
        {/* Client Info */}
        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              {isEditMode ? '✏️ Edit Client Info' : 'Bill To'}
            </Text>
            <Divider style={styles.divider} />

            {isEditMode ? (
              <>
                <TextInput
                  label="Client Name"
                  value={clientName}
                  onChangeText={setClientName}
                  mode="outlined"
                  style={styles.input}
                />
                <TextInput
                  label="Address"
                  value={clientAddress}
                  onChangeText={setClientAddress}
                  mode="outlined"
                  style={styles.input}
                />
                <TextInput
                  label="Email"
                  value={clientEmail}
                  onChangeText={setClientEmail}
                  mode="outlined"
                  style={styles.input}
                  keyboardType="email-address"
                />
                <TextInput
                  label="Phone"
                  value={clientPhone}
                  onChangeText={setClientPhone}
                  mode="outlined"
                  style={styles.input}
                  keyboardType="phone-pad"
                />
              </>
            ) : (
              <>
                <Text style={styles.clientName}>{clientName}</Text>
                {clientAddress && (
                  <Text onPress={() => chooseMapApp(clientAddress)} style={[styles.clientDetail, { textDecorationLine: 'underline' }]}>{clientAddress}</Text>
                )}
                {clientEmail && (
                  <Text style={styles.clientDetail}>📧 {clientEmail}</Text>
                )}
                {clientPhone && (
                  <Text style={styles.clientDetail}>📞 {clientPhone}</Text>
                )}
              </>
            )}
          </Card.Content>
        </Card>

        {/* Invoice Details */}
        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              {isEditMode ? '✏️ Edit Details' : 'Invoice Details'}
            </Text>
            <Divider style={styles.divider} />

            <View style={styles.row}>
              <Text style={styles.label}>Issued:</Text>
              <Text style={styles.value}>{format(new Date(initialInvoice.date), 'MMM d, yyyy')}</Text>
            </View>

            {isEditMode ? (
              <TextInput
                label={isReceipt ? 'Paid On (YYYY-MM-DD)' : 'Due Date (YYYY-MM-DD)'}
                value={isReceipt ? paymentDate : dueDate}
                onChangeText={isReceipt ? setPaymentDate : setDueDate}
                mode="outlined"
                style={styles.input}
              />
            ) : (
              <View style={styles.row}>
                <Text style={styles.label}>{isReceipt ? 'Paid On:' : 'Due:'}</Text>
                <Text style={styles.value}>{format(new Date(isReceipt ? paymentDate : dueDate), 'MMM d, yyyy')}</Text>
              </View>
            )}

            {isReceipt && isEditMode && <TextInput label="Payment Method" value={paymentMethod}
              onChangeText={setPaymentMethod} mode="outlined" style={styles.input} />}
            {isEditMode && !isReceipt ? (
              <TextInput
                label="Terms"
                value={terms}
                onChangeText={setTerms}
                mode="outlined"
                style={styles.input}
                multiline
              />
            ) : (
              !isReceipt && terms && (
                <View style={styles.row}>
                  <Text style={styles.label}>Terms:</Text>
                  <Text style={styles.value}>{terms}</Text>
                </View>
              )
            )}

            <View style={styles.row}>
              <Text style={styles.label}>Jobs:</Text>
              <Text style={styles.value}>{initialInvoice.jobIds.length}</Text>
            </View>
          </Card.Content>
        </Card>

        {/* Line Items */}
        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              {isEditMode ? '✏️ Edit Line Items' : 'Line Items'}
            </Text>
            <Divider style={styles.divider} />

            {lineItems.map((item, index) => (
              <View key={item.id} style={styles.lineItem}>
                {isEditMode ? (
                  <>
                    <TextInput
                      label="Description"
                      value={item.description}
                      onChangeText={(value) => updateLineItem(index, 'description', value)}
                      mode="outlined"
                      style={[styles.input, styles.itemInput]}
                    />
                    <TextInput
                      label="Amount"
                      value={item.amount.toString()}
                      onChangeText={(value) => updateLineItem(index, 'amount', value)}
                      mode="outlined"
                      style={[styles.input, styles.itemInput]}
                      keyboardType="decimal-pad"
                    />
                  </>
                ) : (
                  <>
                    <Text style={styles.itemDescription}>{item.description}</Text>
                    <Text style={styles.itemAmount}>${item.amount.toFixed(2)}</Text>
                  </>
                )}
              </View>
            ))}
          </Card.Content>
        </Card>

        {/* Totals */}
        <Card style={styles.card}>
          <Card.Content>
            <View style={styles.row}>
              <Text style={styles.label}>Subtotal:</Text>
              <Text style={styles.value}>${subtotal.toFixed(2)}</Text>
            </View>

            <Divider style={styles.divider} />

            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total:</Text>
              <Text style={styles.totalValue}>${total.toFixed(2)}</Text>
            </View>
          </Card.Content>
        </Card>

        {/* Notes */}
        <Card style={styles.card}>
          <Card.Content>
            <Text variant="titleMedium" style={styles.sectionTitle}>
              {isEditMode ? '✏️ Edit Notes' : 'Notes'}
            </Text>
            <Divider style={styles.divider} />

            {isEditMode ? (
              <TextInput
                label="Notes"
                value={notes}
                onChangeText={setNotes}
                mode="outlined"
                style={styles.input}
                multiline
                numberOfLines={4}
              />
            ) : (
              notes && <Text style={styles.notesText}>{notes}</Text>
            )}
          </Card.Content>
        </Card>


          </>
        )}

        {/* Status Update */}
        {!isEditMode && !isReceipt && (
          <Card style={styles.card}>
            <Card.Content>
              <Text variant="titleMedium" style={styles.sectionTitle}>Update Status</Text>
              <Divider style={styles.divider} />

              <SegmentedButtons
                value={initialInvoice.status}
                onValueChange={(value: any) => updateStatus(value)}
                buttons={[
                  {
                    value: 'draft',
                    label: 'Draft',
                    icon: 'file-document-outline',
                    disabled: isUpdating,
                  },
                  {
                    value: 'sent',
                    label: 'Sent',
                    icon: 'send',
                    disabled: isUpdating,
                  },
                  {
                    value: 'paid',
                    label: 'Paid',
                    icon: 'check-circle',
                    disabled: isUpdating,
                  },
                  {
                    value: 'overdue',
                    label: 'Overdue',
                    icon: 'alert-circle',
                    disabled: isUpdating,
                  },
                ]}
              />
            </Card.Content>
          </Card>
        )}

        {/* Action Buttons */}
        <View style={styles.actions}>
          {isEditMode ? (
            <>
              <Button
                mode="contained"
                onPress={handleSaveEdit}
                loading={isUpdating}
                disabled={isUpdating}
                style={styles.button}
                icon="content-save"
                buttonColor={Colors.success}
              >
                Save Changes
              </Button>

              <Button
                mode="outlined"
                onPress={handleCancelEdit}
                style={styles.button}
                icon="close"
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              {initialInvoice.status === 'draft' && (
                <Button
                  mode="contained"
                  onPress={() => setIsEditMode(true)}
                  style={styles.button}
                  icon="pencil"
                  buttonColor={Colors.primary}
                >
                  Edit Draft
                </Button>
              )}

              {!isReceipt && initialInvoice.status !== 'paid' && <>
                <Text variant="titleSmall">Record a customer payment</Text>
                <Text>Balance due: {'$' + Math.max(0, Number(initialInvoice.total) - Number(initialInvoice.amountPaid || 0)).toFixed(2)}</Text>
                <TextInput label="Payment received ($)" value={paymentAmount} onChangeText={setPaymentAmount}
                  keyboardType="decimal-pad" mode="outlined" style={styles.input} />
                <TextInput label="Paid On (YYYY-MM-DD)" value={paymentDate} onChangeText={setPaymentDate} mode="outlined" style={styles.input} />
                <TextInput label="Payment Method (optional)" value={paymentMethod} onChangeText={setPaymentMethod} mode="outlined" style={styles.input} />
                <Button mode="outlined" onPress={handleRecordPayment} loading={isUpdating} disabled={isUpdating}
                  style={styles.button} icon="cash-check">Record Payment</Button>
              </>}
              {!isReceipt && Number(initialInvoice.amountPaid || 0) > 0 && <Text>
                {'Paid: $' + Number(initialInvoice.amountPaid || 0).toFixed(2) + ' · Balance: $' + Math.max(0, Number(initialInvoice.total) - Number(initialInvoice.amountPaid || 0)).toFixed(2)}
              </Text>}
              {!isReceipt && initialInvoice.status === 'paid' && <>
                <TextInput label="Paid On (YYYY-MM-DD)" value={paymentDate} onChangeText={setPaymentDate} mode="outlined" style={styles.input} />
                <TextInput label="Payment Method (optional)" value={paymentMethod} onChangeText={setPaymentMethod} mode="outlined" style={styles.input} />
                <Button mode="contained" onPress={handleCreateReceipt} loading={isUpdating} disabled={isUpdating}
                  style={styles.button} icon="receipt">Create Paid Receipt</Button>
              </>}
              <Button
                mode="contained"
                onPress={handleViewPDF}
                style={styles.button}
                icon="file-pdf-box"
                buttonColor={Colors.secondary}
              >
                View/Share Exact PDF
              </Button>

              <Button
                mode="contained"
                onPress={handleSend}
                style={styles.button}
                icon="send"
                buttonColor={Colors.success}
              >
                Send {isReceipt ? 'Receipt' : 'Invoice'}
              </Button>
              <Text style={styles.previewSubtitle}>
                {!isReceipt && 'After sending your invoice, select Sent above to update its status.'}
              </Text>
            </>
          )}

          <Button
            mode="contained"
            onPress={handleDelete}
            loading={isDeleting}
            disabled={isDeleting || isEditMode}
            style={styles.button}
            icon="delete"
            buttonColor={Colors.error}
          >
            Delete Invoice
          </Button>
        </View>
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((Colors) => ({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    ...Shadows.medium,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: Colors.textInverse,
    flex: 1,
  },
  statusChip: {
    height: 32,
    padding:10
  },
  content: {
    padding: Spacing.md,
  },
  previewTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 4,
  },
  previewSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginBottom: Spacing.md,
  },
  card: {
    marginBottom: Spacing.md,
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginBottom: Spacing.sm,
  },
  divider: {
    marginVertical: Spacing.md,
  },
  input: {
    marginBottom: Spacing.sm,
  },
  itemInput: {
    marginBottom: Spacing.xs,
  },
  clientName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.text,
    marginBottom: Spacing.xs,
  },
  clientDetail: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  label: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  value: {
    fontSize: 14,
    color: Colors.text,
    fontWeight: '500',
  },
  lineItem: {
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  itemDescription: {
    fontSize: 13,
    color: Colors.text,
    flex: 1,
  },
  itemAmount: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primary,
    marginLeft: Spacing.md,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: Spacing.md,
  },
  totalLabel: {
    fontSize: 18,
    fontWeight: 'bold',
    color: Colors.text,
  },
  totalValue: {
    fontSize: 24,
    fontWeight: 'bold',
    color: Colors.primary,
  },
  notesText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 20,
  },
  actions: {
    marginTop: Spacing.lg,
    marginBottom: Spacing.xl,
    gap: Spacing.sm,
  },
  button: {
    paddingVertical: Spacing.sm,
  },
}));