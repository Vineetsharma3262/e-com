import { Suspense } from "react";
import { PaymentReturnView } from "@/components/PaymentReturnView";

export const metadata = { title: "Confirming your payment" };

export default function CheckoutReturnPage() {
  return (
    <Suspense fallback={null}>
      <PaymentReturnView />
    </Suspense>
  );
}
