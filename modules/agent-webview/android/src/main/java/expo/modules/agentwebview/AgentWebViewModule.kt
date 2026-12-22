package expo.modules.agentwebview

import androidx.webkit.WebViewFeature
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

private const val MAX_REPLY = 2_000_000

class AgentWebViewModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AgentWebView")

    /** Agent mode needs isolated script worlds. Without them the app only browses. */
    Function("isSupported") {
      WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)
    }

    /** Ignores touches while another app's window covers this one. */
    AsyncFunction("hardenWindow") {
      appContext.currentActivity?.window?.decorView?.filterTouchesWhenObscured = true
    }.runOnQueue(Queues.MAIN)

    /**
     * Sends a model request. React Native's fetch cannot refuse redirects, and a
     * redirect could carry the key to another host. Here a redirect is an error.
     */
    AsyncFunction("postJson") Coroutine { url: String, headers: Map<String, String>, body: String, timeoutMs: Int ->
      withContext(Dispatchers.IO) { post(url, headers, body, timeoutMs) }
    }

    View(AgentWebView::class) {
      Events("onPage", "onBlocked")
      Prop("devOrigin") { view: AgentWebView, value: String? -> view.setDevOrigin(value) }
      Prop("approved") { view: AgentWebView, value: List<String>? -> view.setApproved(value) }
      Prop("script") { view: AgentWebView, value: String -> view.setScript(value) }
      AsyncFunction("load") { view: AgentWebView, url: String -> view.load(url) }
      AsyncFunction("back") { view: AgentWebView -> view.back() }
      AsyncFunction("reload") { view: AgentWebView -> view.reload() }
      AsyncFunction("run") { view: AgentWebView, source: String, promise: Promise -> view.run(source, promise) }
      AsyncFunction("clearData") { view: AgentWebView, promise: Promise -> view.clearData(promise) }
      OnViewDestroys { view: AgentWebView -> view.release() }
    }
  }

  private fun post(url: String, headers: Map<String, String>, body: String, timeoutMs: Int): Map<String, Any> {
    val c = URL(url).openConnection() as HttpURLConnection
    try {
      c.instanceFollowRedirects = false
      c.useCaches = false
      c.connectTimeout = minOf(timeoutMs, 20_000)
      c.readTimeout = timeoutMs
      c.requestMethod = "POST"
      c.doOutput = true
      headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
      c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
      val status = c.responseCode
      // An error body can repeat the request, so it is not read.
      val text = if (status in 200..299) c.inputStream.use { read(it) } else ""
      return mapOf("status" to status, "body" to text)
    } finally {
      c.disconnect()
    }
  }

  private fun read(input: InputStream): String {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(16_384)
    while (true) {
      val n = input.read(buffer)
      if (n < 0) break
      out.write(buffer, 0, n)
      check(out.size() <= MAX_REPLY) { "Reply is too large" }
    }
    return out.toString("UTF-8")
  }
}
