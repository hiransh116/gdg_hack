import Razorpay from 'razorpay';
import {validatePaymentVerification,validateWebhookSignature} from 'razorpay/dist/utils/razorpay-utils.js';

// No fallback or fake-success branch: every operation uses Razorpay's API.
export function razorpayProvider(env) {
  const api=new Razorpay({key_id:env.RAZORPAY_KEY_ID,key_secret:env.RAZORPAY_KEY_SECRET});
  return {
    createOrder:data=>api.orders.create(data),
    payment:id=>api.payments.fetch(id),
    account:id=>api.accounts.fetch(id),
    routeProduct:(account,product)=>api.products.fetch(account,product),
    orderPayments:id=>api.orders.fetchPayments(id),
    verifyCheckout:(orderId,paymentId,signature)=>validatePaymentVerification({order_id:orderId,payment_id:paymentId},signature,env.RAZORPAY_KEY_SECRET),
    verifyWebhook:(raw,signature)=>validateWebhookSignature(raw,signature,env.RAZORPAY_WEBHOOK_SECRET),
    refund:(id,data)=>api.payments.refund(id,data),
    refunds:id=>api.payments.fetchMultipleRefund(id,{count:100}),
    transfer:(id,data)=>api.payments.transfer(id,{transfers:[data]}),
    transfers:id=>api.payments.fetchTransfer(id),
  };
}
