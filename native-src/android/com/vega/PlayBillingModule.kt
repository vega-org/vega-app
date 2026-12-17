package com.vega

import com.android.billingclient.api.AcknowledgePurchaseParams
import com.android.billingclient.api.BillingClient
import com.android.billingclient.api.BillingClientStateListener
import com.android.billingclient.api.BillingFlowParams
import com.android.billingclient.api.BillingResult
import com.android.billingclient.api.ConsumeParams
import com.android.billingclient.api.PendingPurchasesParams
import com.android.billingclient.api.ProductDetails
import com.android.billingclient.api.Purchase
import com.android.billingclient.api.QueryProductDetailsParams
import com.android.billingclient.api.QueryPurchasesParams
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray

class PlayBillingModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private var client: BillingClient? = null
    private val connectionWaiters = mutableListOf<Pair<Promise, (BillingClient) -> Unit>>()
    private var closed = false

    override fun getName() = "VegaPlayBilling"

    private fun purchaseArray(purchases: List<Purchase>): WritableArray =
        Arguments.createArray().apply {
            purchases.forEach { purchase ->
                pushMap(Arguments.createMap().apply {
                    putArray("productIds", Arguments.fromList(purchase.products))
                    putString("purchaseToken", purchase.purchaseToken)
                    putInt("state", purchase.purchaseState)
                    putBoolean("acknowledged", purchase.isAcknowledged)
                })
            }
        }

    private fun withClient(promise: Promise, action: (BillingClient) -> Unit) {
        context.runOnUiQueueThread {
            if (closed) {
                promise.reject("BILLING_CLOSED", "Google Play Billing has closed")
                return@runOnUiQueueThread
            }
            val billing = client ?: BillingClient.newBuilder(context)
                .enablePendingPurchases(
                    PendingPurchasesParams.newBuilder().enableOneTimeProducts().build(),
                )
                .enableAutoServiceReconnection()
                .setListener { result, purchases ->
                    if (context.hasActiveReactInstance()) {
                        context.emitDeviceEvent("VegaPlayBillingPurchaseUpdated", Arguments.createMap().apply {
                            putInt("responseCode", result.responseCode)
                            putString("message", result.debugMessage)
                            putArray("purchases", purchaseArray(purchases.orEmpty()))
                        })
                    }
                }
                .build()
                .also { client = it }
            if (billing.isReady) {
                action(billing)
                return@runOnUiQueueThread
            }
            connectionWaiters.add(promise to action)
            if (connectionWaiters.size > 1) return@runOnUiQueueThread
            billing.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(result: BillingResult) {
                    context.runOnUiQueueThread {
                        val waiting = connectionWaiters.toList()
                        connectionWaiters.clear()
                        waiting.forEach { (waitingPromise, run) ->
                            if (result.responseCode == BillingClient.BillingResponseCode.OK) run(billing)
                            else reject(waitingPromise, result)
                        }
                    }
                }

                override fun onBillingServiceDisconnected() = Unit
            })
        }
    }

    private fun reject(promise: Promise, result: BillingResult) {
        promise.reject("BILLING_${result.responseCode}", result.debugMessage)
    }

    private fun queryProduct(
        billing: BillingClient,
        productId: String,
        promise: Promise,
        onProduct: (ProductDetails) -> Unit,
    ) {
        val product = QueryProductDetailsParams.Product.newBuilder()
            .setProductId(productId)
            .setProductType(BillingClient.ProductType.INAPP)
            .build()
        val params = QueryProductDetailsParams.newBuilder().setProductList(listOf(product)).build()
        billing.queryProductDetailsAsync(params) { result, query ->
            val details = query.productDetailsList.firstOrNull()
            if (result.responseCode != BillingClient.BillingResponseCode.OK) reject(promise, result)
            else if (details == null) promise.reject("BILLING_PRODUCT_UNAVAILABLE", "Product is unavailable in Google Play")
            else onProduct(details)
        }
    }

    @ReactMethod
    fun getProduct(productId: String, promise: Promise) = withClient(promise) { billing ->
        queryProduct(billing, productId, promise) { details ->
            promise.resolve(Arguments.createMap().apply {
                putString("id", details.productId)
                putString("name", details.name)
                putString("description", details.description)
                putArray("offers", Arguments.createArray().apply {
                    details.oneTimePurchaseOfferDetailsList.orEmpty().forEach { offer ->
                        pushMap(Arguments.createMap().apply {
                            putString("token", offer.offerToken)
                            putString("price", offer.formattedPrice)
                        })
                    }
                })
            })
        }
    }

    @ReactMethod
    fun launchPurchase(productId: String, offerToken: String, promise: Promise) = withClient(promise) { billing ->
        queryProduct(billing, productId, promise) { details ->
            context.runOnUiQueueThread {
                val activity = context.currentActivity
                if (activity == null || activity.isFinishing) {
                    promise.reject("BILLING_NO_ACTIVITY", "Google Play Billing requires an active screen")
                    return@runOnUiQueueThread
                }
                if (details.oneTimePurchaseOfferDetailsList.orEmpty().none { it.offerToken == offerToken }) {
                    promise.reject("BILLING_OFFER_UNAVAILABLE", "Reload the product price and try again")
                    return@runOnUiQueueThread
                }
                val item = BillingFlowParams.ProductDetailsParams.newBuilder()
                    .setProductDetails(details)
                    .setOfferToken(offerToken)
                    .build()
                val params = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(item)).build()
                complete(promise, billing.launchBillingFlow(activity, params))
            }
        }
    }

    @ReactMethod
    fun getPurchases(promise: Promise) = withClient(promise) { billing ->
        val params = QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build()
        billing.queryPurchasesAsync(params) { result, purchases ->
            if (result.responseCode == BillingClient.BillingResponseCode.OK) {
                promise.resolve(purchaseArray(purchases))
            } else {
                reject(promise, result)
            }
        }
    }

    @ReactMethod
    fun finishPurchase(purchaseToken: String, consumable: Boolean, promise: Promise) = withClient(promise) { billing ->
        if (consumable) {
            val params = ConsumeParams.newBuilder().setPurchaseToken(purchaseToken).build()
            billing.consumeAsync(params) { result, _ -> complete(promise, result) }
        } else {
            val params = AcknowledgePurchaseParams.newBuilder().setPurchaseToken(purchaseToken).build()
            billing.acknowledgePurchase(params) { result -> complete(promise, result) }
        }
    }

    private fun complete(promise: Promise, result: BillingResult) {
        if (result.responseCode == BillingClient.BillingResponseCode.OK) promise.resolve(null)
        else reject(promise, result)
    }

    override fun invalidate() {
        context.runOnUiQueueThread {
            closed = true
            connectionWaiters.forEach { (promise, _) ->
                promise.reject("BILLING_CLOSED", "Google Play Billing has closed")
            }
            connectionWaiters.clear()
            client?.endConnection()
            client = null
        }
        super.invalidate()
    }
}
