package expo.modules.edradocument

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.ViewGroup
import android.widget.AbsListView
import android.widget.BaseAdapter
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.ListView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

/**
 * Downloads, opens and shows one document. Pages are rendered lazily on one worker thread at the current
 * zoom width and recycled by a [ListView], so memory stays bounded for long PDFs. Pinch or double-tap zooms
 * (up to [MAX_ZOOM]); a zoomed document pans horizontally. No sharing, saving, copying or external viewer.
 */
@SuppressLint("ViewConstructor")
class EdraDocumentView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true

  private val onState by EventDispatcher<Map<String, Any>>()

  var url: String? = null
  var pageLabelTemplate: String? = null
  var documentLabel: String? = null

  private val main = Handler(Looper.getMainLooper())
  private var worker: ExecutorService? = Executors.newSingleThreadExecutor()
  private var released = false

  /** Increments on every load and on release; stale worker results are discarded. */
  private var generation = 0
  private var loadedUrl: String? = null
  private var downloader: DocumentDownloader? = null

  /** Owned by the worker thread only. */
  private var source: DocumentSource? = null

  // Main-thread state.
  private var aspects = FloatArray(0)
  private var zoom = 1f
  private var viewportWidth = 0
  private var renderWidth = 0
  private val pending = HashSet<Int>()
  private val failedPages = HashSet<Int>()
  private val cache = object : LruCache<Int, Bitmap>(cacheBytes()) {
    override fun sizeOf(key: Int, value: Bitmap) = value.byteCount
  }

  private val gap = (8 * resources.displayMetrics.density).toInt()
  private val adapter = PageAdapter()
  private val list = ListView(context).apply {
    divider = ColorDrawable(Color.TRANSPARENT)
    dividerHeight = gap
    isVerticalScrollBarEnabled = true
    selector = ColorDrawable(Color.TRANSPARENT)
    isFocusable = true
    itemsCanFocus = false
    adapter = this@EdraDocumentView.adapter
  }
  private val content = FrameLayout(context).apply {
    addView(list, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }
  private val horizontal = HorizontalScrollView(context).apply {
    isHorizontalScrollBarEnabled = true
    isFillViewport = true
    addView(content, ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.MATCH_PARENT))
  }

  private var pinching = false
  private val scaleDetector = ScaleGestureDetector(
    context,
    object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
      override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
        if (aspects.isEmpty()) return false
        pinching = true
        parent?.requestDisallowInterceptTouchEvent(true)
        return true
      }

      override fun onScale(detector: ScaleGestureDetector): Boolean {
        applyZoom(zoom * detector.scaleFactor, detector.focusX, detector.focusY, rerender = false)
        return true
      }

      override fun onScaleEnd(detector: ScaleGestureDetector) {
        rerenderAtZoom()
      }
    },
  )
  private val tapDetector = GestureDetector(
    context,
    object : GestureDetector.SimpleOnGestureListener() {
      override fun onDoubleTap(e: MotionEvent): Boolean {
        if (aspects.isEmpty()) return false
        applyZoom(if (zoom > 1.01f) 1f else DOUBLE_TAP_ZOOM, e.x, e.y, rerender = true)
        return true
      }
    },
  )
  private var childrenCancelled = false

  init {
    orientation = VERTICAL
    addView(horizontal, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  /** Called after each batch of prop updates. Starts a load when the URL changes. */
  fun commitProps() {
    list.contentDescription = documentLabel
    if (released) return
    if (url != loadedUrl) start(url)
  }

  private fun start(target: String?) {
    loadedUrl = target
    val token = ++generation
    downloader?.cancel()
    resetPages()
    if (target == null) return
    emit("loading")
    val loader = DocumentDownloader(context.cacheDir)
    downloader = loader
    execute {
      source?.close()
      source = null
      if (token != generation) return@execute
      val opened = try {
        DocumentSource.open(loader.download(target))
      } catch (error: DocumentException) {
        post(token) { fail(error.failure) }
        return@execute
      } catch (ignored: Throwable) {
        post(token) { fail(DocumentFailure.UNSUPPORTED) }
        return@execute
      }
      if (token != generation) {
        opened.close()
        return@execute
      }
      source = opened
      val pageAspects = FloatArray(opened.pageCount) { opened.aspect(it) }
      post(token) {
        aspects = pageAspects
        adapter.notifyDataSetChanged()
        emit("ready", "pageCount" to pageAspects.size)
      }
    }
  }

  private fun fail(failure: DocumentFailure) {
    resetPages()
    emit("failed", "reason" to failure.code)
  }

  /** Cancels the transfer, closes the document and frees every page. Called when React removes the view. */
  fun release() {
    if (released) return
    released = true
    generation++
    downloader?.cancel()
    downloader = null
    resetPages()
    execute {
      source?.close()
      source = null
    }
    worker?.shutdown()
    worker = null
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    // Reclaim page bitmaps while offscreen; visible pages render again on return.
    if (!released) cache.evictAll()
  }

  private fun resetPages() {
    aspects = FloatArray(0)
    pending.clear()
    failedPages.clear()
    cache.evictAll()
    zoom = 1f
    renderWidth = if (viewportWidth > 0) contentWidth() else 0
    horizontal.scrollTo(0, 0)
    updateContentWidth()
    adapter.notifyDataSetChanged()
    for (index in 0 until list.childCount) (list.getChildAt(index) as? ImageView)?.setImageDrawable(null)
  }

  // Layout and zoom.

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w != viewportWidth && w > 0) {
      viewportWidth = w
      updateContentWidth()
      rerenderAtZoom()
    }
  }

  private fun contentWidth() = (viewportWidth * zoom).toInt().coerceAtLeast(1)

  private fun updateContentWidth() {
    val params = list.layoutParams ?: return
    val width = if (viewportWidth > 0) contentWidth() else ViewGroup.LayoutParams.MATCH_PARENT
    if (params.width != width) {
      params.width = width
      list.layoutParams = params
    }
  }

  private fun applyZoom(target: Float, focusX: Float, focusY: Float, rerender: Boolean) {
    val next = target.coerceIn(1f, MAX_ZOOM)
    if (viewportWidth <= 0 || next == zoom) return
    val ratio = next / zoom
    val first = list.firstVisiblePosition
    val firstTop = list.getChildAt(0)?.top ?: 0
    val scrollX = horizontal.scrollX
    zoom = next
    updateContentWidth()
    if (rerender) {
      rerenderAtZoom()
    } else {
      // Resize currently visible children in place during active pinch frames instead of forcing full ListView rebind at 60 Hz.
      val width = contentWidth()
      for (index in 0 until list.childCount) {
        val child = list.getChildAt(index) as? ImageView ?: continue
        val page = child.tag as? Int ?: continue
        if (page !in aspects.indices) continue
        val height = (width * aspects[page]).toInt().coerceAtLeast(1)
        val params = child.layoutParams
        if (params != null && (params.width != width || params.height != height)) {
          params.width = width
          params.height = height
          child.layoutParams = params
        }
      }
      list.requestLayout()
    }
    list.setSelectionFromTop(first, (focusY - (focusY - firstTop) * ratio).toInt())
    horizontal.post { horizontal.scrollTo(((scrollX + focusX) * ratio - focusX).toInt(), 0) }
  }

  /** Renders visible pages again at the settled zoom width; old bitmaps stay visible until replaced. */
  private fun rerenderAtZoom() {
    val width = contentWidth()
    if (width == renderWidth) return
    renderWidth = width
    cache.evictAll()
    pending.clear()
    failedPages.clear()
    adapter.notifyDataSetChanged()
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    scaleDetector.onTouchEvent(event)
    if (!pinching) tapDetector.onTouchEvent(event)
    val ended = event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL
    if (pinching) {
      if (!childrenCancelled) {
        // Stop the list or pan from scrolling under the pinch.
        val cancel = MotionEvent.obtain(event).apply { action = MotionEvent.ACTION_CANCEL }
        super.dispatchTouchEvent(cancel)
        cancel.recycle()
        childrenCancelled = true
      }
      if (ended) {
        pinching = false
        childrenCancelled = false
      }
      return true
    }
    return super.dispatchTouchEvent(event)
  }

  // Rendering.

  private fun requestRender(page: Int) {
    if (page in pending || page in failedPages || renderWidth <= 0) return
    pending.add(page)
    val token = generation
    val width = renderWidth
    execute {
      val current = source
      if (token != generation || current == null) return@execute
      val bitmap = try {
        current.render(page, width)
      } catch (ignored: Throwable) {
        null
      }
      post(token) {
        if (width != renderWidth) return@post
        pending.remove(page)
        if (bitmap == null) {
          failedPages.add(page)
          return@post
        }
        cache.put(page, bitmap)
        for (index in 0 until list.childCount) {
          val child = list.getChildAt(index) as? ImageView ?: continue
          if (child.tag == page) child.setImageBitmap(bitmap)
        }
      }
    }
  }

  private inner class PageAdapter : BaseAdapter() {
    override fun getCount() = aspects.size

    override fun getItem(position: Int): Any = position

    override fun getItemId(position: Int) = position.toLong()

    override fun hasStableIds() = true

    // Disabled items are announced as "disabled" by TalkBack; no item click listener is set.
    override fun isEnabled(position: Int) = true

    override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
      val view = (convertView as? ImageView) ?: ImageView(context).apply {
        scaleType = ImageView.ScaleType.FIT_XY
        setBackgroundColor(PLACEHOLDER)
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
      }
      val height = (contentWidth() * aspects[position]).toInt().coerceAtLeast(1)
      view.layoutParams = AbsListView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, height)
      view.contentDescription = pageLabel(position)
      val bitmap = cache.get(position)
      if (bitmap != null) {
        view.setImageBitmap(bitmap)
      } else {
        // Keep this page's previous-zoom bitmap until the new one arrives; clear a recycled page's.
        if (view.tag != position) view.setImageDrawable(null)
        requestRender(position)
      }
      view.tag = position
      return view
    }
  }

  private fun pageLabel(position: Int): String {
    val template = pageLabelTemplate ?: "Page {page} of {count}"
    return template.replace("{page}", (position + 1).toString()).replace("{count}", aspects.size.toString())
  }

  // Threading helpers.

  private fun execute(task: () -> Unit) {
    try {
      worker?.execute(Runnable { task() })
    } catch (ignored: RejectedExecutionException) {
    }
  }

  private fun post(token: Int, task: () -> Unit) {
    main.post { if (token == generation && !released) task() }
  }

  private fun emit(state: String, vararg extra: Pair<String, Any>) {
    onState(mapOf("state" to state, *extra))
  }

  private fun cacheBytes(): Int {
    val max = Runtime.getRuntime().maxMemory()
    return (max / 8).coerceAtMost(48L * 1024 * 1024).coerceAtLeast(8L * 1024 * 1024).toInt()
  }

  companion object {
    private const val MAX_ZOOM = 3f
    private const val DOUBLE_TAP_ZOOM = 2f
    private val PLACEHOLDER = Color.argb(20, 128, 128, 128)
  }
}
