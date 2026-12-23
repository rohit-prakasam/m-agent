package expo.modules.agentwebview

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptExecutionException
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewOutcomeReceiver
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

private const val WORLD = "mnm"
private const val PORT = "mnmPort"
private const val MAX_FILE = 50_000_000L

/**
 * One browser view. The page reader runs in an isolated script world that the
 * page cannot see. Main-page requests to sites that are not approved are blocked.
 */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
class AgentWebView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPage by EventDispatcher()
  private val onBlocked by EventDispatcher()

  /** Read by shouldInterceptRequest, which does not run on the main thread. */
  @Volatile private var approved: Set<String>? = null
  @Volatile private var insecure: Set<String> = emptySet()

  private var script: String? = null
  private var reader: JavaScriptReplyProxy? = null
  /** Scripts whose answer has not arrived. Main thread only. */
  private val running = LinkedHashSet<Promise>()
  /** Name of the last file that a page saved. Asking for it clears it. */
  @Volatile private var saved: String? = null
  private var web: WebView = build()

  /** WebView drops the answer of a script when its page goes away, so the caller would wait forever. */
  private fun pageLeft() {
    reader = null
    val lost = running.toList()
    running.clear()
    lost.forEach { it.reject(CodedException("PAGE_LEFT", "The page changed before it answered", null)) }
  }

  private fun origin(u: Uri): String {
    val port = if (u.port == -1) "" else ":${u.port}"
    return "${u.scheme?.lowercase()}://${u.host?.lowercase()}$port"
  }

  private fun allowed(u: Uri): Boolean {
    val o = origin(u)
    if (u.scheme?.lowercase() != "https" && o !in insecure) return false
    if (!u.userInfo.isNullOrEmpty()) return false
    return approved?.contains(o) ?: true
  }

  fun downloaded(): String? { val name = saved; saved = null; return name }

  /** Saves a file from a site to the Downloads folder. A redirect could carry the sign-in to another site, so it is refused. */
  private fun save(url: String, agent: String?, disposition: String?, type: String?) {
    val u = Uri.parse(url)
    if (!allowed(u)) { blocked(u); return }
    val cookie = CookieManager.getInstance().getCookie(url)
    val files = context.applicationContext.contentResolver
    thread {
      var entry: Uri? = null
      try {
        val c = URL(url).openConnection() as HttpURLConnection
        try {
          c.instanceFollowRedirects = false
          c.connectTimeout = 20_000
          c.readTimeout = 30_000
          if (cookie != null) c.setRequestProperty("Cookie", cookie)
          if (agent != null) c.setRequestProperty("User-Agent", agent)
          check(c.responseCode == 200) { "No file" }
          val mime = (type ?: c.contentType ?: "").substringBefore(';').trim().ifEmpty { "application/octet-stream" }
          val name = URLUtil.guessFileName(url, disposition, mime)
          val made = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
          })
          entry = made
          checkNotNull(made) { "No storage" }
          var total = 0L
          c.inputStream.use { input ->
            checkNotNull(files.openOutputStream(made)).use { out ->
              val buffer = ByteArray(16_384)
              while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                total += n
                check(total <= MAX_FILE) { "File is too large" }
                out.write(buffer, 0, n)
              }
            }
          }
          check(total > 0) { "Empty file" }
          files.update(made, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
          entry = null
          saved = name
        } finally { c.disconnect() }
      } catch (e: Exception) {
        // A part of a file is worse than none.
        entry?.let { runCatching { files.delete(it, null, null) } }
      }
    }
  }

  private fun blocked(u: Uri) {
    post { onBlocked(mapOf("host" to (u.host ?: ""), "scheme" to (u.scheme ?: ""))) }
  }

  /** Only the test build has this entry, so that test tools can look at the page. */
  private fun isTestBuild(): Boolean =
    context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData?.getBoolean("mnm.webview.debug", false) == true

  private fun build(): WebView {
    if (isTestBuild()) WebView.setWebContentsDebuggingEnabled(true)
    val view = WebView(context)
    // Some phones recolor light pages in dark mode, which can make them unreadable.
    view.isForceDarkAllowed = false
    view.setBackgroundColor(android.graphics.Color.WHITE)
    view.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      safeBrowsingEnabled = true
      setGeolocationEnabled(false)
      setSupportMultipleWindows(false)
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, false)
    view.setDownloadListener { url, agent, disposition, type, _ -> save(url, agent, disposition, type) }
    view.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
        if (!r.isForMainFrame || allowed(r.url)) return false
        blocked(r.url)
        return true
      }

      // Also covers form submissions, which shouldOverrideUrlLoading does not see.
      override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
        if (!r.isForMainFrame || allowed(r.url)) return null
        blocked(r.url)
        return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
      }

      override fun onPageStarted(v: WebView, url: String, favicon: Bitmap?) {
        pageLeft()
        // A server redirect is not reported before it is followed, so check the result too.
        val u = Uri.parse(url)
        if (url != "about:blank" && !allowed(u)) {
          v.stopLoading()
          v.loadUrl("about:blank")
          blocked(u)
          return
        }
        onPage(mapOf("url" to url, "loading" to true))
      }

      override fun onPageFinished(v: WebView, url: String) {
        CookieManager.getInstance().flush()
        onPage(mapOf("url" to url, "loading" to false))
      }

      override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
        pageLeft()
        removeView(v)
        v.destroy()
        web = build()
        install()
        onPage(mapOf("url" to "", "loading" to false))
        return true
      }
    }
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    return view
  }

  fun setScript(value: String) {
    if (script != null) return
    script = value
    install()
  }

  private fun install() {
    val source = script ?: return
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)) return
    val world = WebViewCompat.getExecutionWorld(web, WORLD)
    val everywhere = setOf("*")
    WebViewCompat.addWebMessageListener(web, PORT, everywhere, world) { _, _, _, isMainFrame, proxy ->
      if (isMainFrame) reader = proxy
    }
    WebViewCompat.addJavaScriptOnEvent(web, source, WebViewCompat.INJECTION_EVENT_DOCUMENT_END, everywhere, world)
  }

  /** Sites that the user allowed to open without https. */
  fun setInsecure(origins: List<String>) { insecure = origins.toSet() }

  /** null means normal browsing on any https site. */
  fun setApproved(origins: List<String>?) { approved = origins?.toSet() }

  fun load(url: String) {
    val u = Uri.parse(url)
    if (allowed(u)) web.loadUrl(url) else blocked(u)
  }

  fun back() { if (web.canGoBack()) web.goBack() }
  fun reload() { web.reload() }

  fun run(source: String, promise: Promise) {
    val target = reader
    if (target == null) {
      promise.reject(CodedException("NOT_READY", "The page is not ready", null))
      return
    }
    running.add(promise)
    target.executeJavaScript(source, object : WebViewOutcomeReceiver<String, JavaScriptExecutionException> {
      override fun onResult(result: String?) { if (running.remove(promise)) promise.resolve(result) }
      override fun onError(error: JavaScriptExecutionException) {
        if (running.remove(promise)) promise.reject(CodedException("SCRIPT_FAILED", "The page script failed", error))
      }
    })
  }

  fun clearData(promise: Promise) {
    WebStorage.getInstance().deleteAllData()
    web.clearCache(true)
    web.clearHistory()
    CookieManager.getInstance().removeAllCookies {
      CookieManager.getInstance().flush()
      promise.resolve(null)
    }
  }

  fun release() {
    pageLeft()
    web.stopLoading()
    web.destroy()
  }
}
