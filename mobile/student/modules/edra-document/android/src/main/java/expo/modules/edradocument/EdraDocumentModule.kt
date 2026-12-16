package expo.modules.edradocument

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android only: an in-app viewer for one private lesson document (PDF or image) at a signed HTTPS URL.
 * The URL is never logged, shared, cached or handed to another app.
 */
class EdraDocumentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EdraDocument")

    OnCreate {
      appContext.reactContext?.let { DocumentDownloader.sweep(it.cacheDir) }
    }

    View(EdraDocumentView::class) {
      Events("onState")

      Prop("url") { view: EdraDocumentView, url: String? ->
        view.url = url
      }

      Prop("pageLabelTemplate") { view: EdraDocumentView, template: String? ->
        view.pageLabelTemplate = template
      }

      Prop("documentLabel") { view: EdraDocumentView, label: String? ->
        view.documentLabel = label
      }

      OnViewDidUpdateProps { view: EdraDocumentView ->
        view.commitProps()
      }

      OnViewDestroys { view: EdraDocumentView ->
        view.release()
      }
    }
  }
}
