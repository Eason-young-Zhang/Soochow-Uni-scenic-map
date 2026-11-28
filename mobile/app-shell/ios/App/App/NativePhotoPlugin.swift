import Capacitor
import Photos
import PhotosUI
import UIKit

@objc(NativePhotoPlugin)
public class NativePhotoPlugin: CAPPlugin, CAPBridgedPlugin, PHPickerViewControllerDelegate {
    public let identifier = "NativePhotoPlugin"
    public let jsName = "NativePhoto"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pickImageWithMetadata", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "releaseTemporaryImages", returnType: CAPPluginReturnPromise)
    ]

    private var pendingCall: CAPPluginCall?
    private var exportedFiles: [String: URL] = [:]
    private var photoDirectory: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("suda-blossom-native-photos", isDirectory: true)
    }

    @objc func releaseTemporaryImages(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            for name in call.getArray("fileNames", String.self) ?? [] {
                guard let file = self.exportedFiles[name] else { continue }
                do {
                    try FileManager.default.removeItem(at: file)
                    self.exportedFiles.removeValue(forKey: name)
                } catch { /* Keep tracked file for the expiry sweep. */ }
            }
            call.resolve()
        }
    }

    private func pruneTemporaryImages() {
        let manager = FileManager.default
        guard let files = try? manager.contentsOfDirectory(at: photoDirectory, includingPropertiesForKeys: [.contentModificationDateKey, .isRegularFileKey, .isSymbolicLinkKey]) else { return }
        for file in files {
            guard file.lastPathComponent.hasPrefix("native-photo-"), file.pathExtension == "jpg",
                  let values = try? file.resourceValues(forKeys: [.contentModificationDateKey, .isRegularFileKey, .isSymbolicLinkKey]),
                  values.isRegularFile == true, values.isSymbolicLink != true,
                  let modified = values.contentModificationDate, modified < Date().addingTimeInterval(-86400) else { continue }
            do { try manager.removeItem(at: file); exportedFiles.removeValue(forKey: file.lastPathComponent) }
            catch { /* Retry on the next picker invocation. */ }
        }
    }

    @objc func pickImageWithMetadata(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            guard self.pendingCall == nil else {
                call.reject("已有相册选择流程正在进行。", "PICKER_BUSY")
                return
            }
            guard let viewController = self.bridge?.viewController else {
                call.reject("无法打开系统相册。", "PICKER_UNAVAILABLE")
                return
            }

            self.pruneTemporaryImages()
            self.pendingCall = call
            var configuration = PHPickerConfiguration(photoLibrary: .shared())
            configuration.filter = .images
            configuration.selectionLimit = 3
            configuration.preferredAssetRepresentationMode = .current

            let picker = PHPickerViewController(configuration: configuration)
            picker.delegate = self
            viewController.present(picker, animated: true)
        }
    }

    public func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let call = pendingCall else { return }
        guard !results.isEmpty else {
            pendingCall = nil
            call.reject("用户取消选择照片。", "PICKER_CANCELLED")
            return
        }

        let group = DispatchGroup()
        let resultLock = NSLock()
        var exportedItems = Array<[String: Any]?>(repeating: nil, count: results.count)
        var exportError: Error?

        for (index, result) in results.enumerated() {
            group.enter()
            let asset = fetchAsset(for: result.assetIdentifier)
            result.itemProvider.loadObject(ofClass: UIImage.self) { [weak self] object, error in
                resultLock.lock()
                defer { resultLock.unlock(); group.leave() }
                guard let self = self else { return }
                if let error = error {
                    exportError = error
                    return
                }
                guard let image = object as? UIImage else {
                    exportError = NSError(domain: "NativePhotoPlugin", code: 2, userInfo: [NSLocalizedDescriptionKey: "PHOTO_READ_EMPTY"])
                    return
                }

                do {
                    exportedItems[index] = try self.writeJpegResponse(from: image, asset: asset)
                } catch {
                    exportError = error
                }
            }
        }

        group.notify(queue: .main) {
            self.pendingCall = nil
            if let exportError = exportError {
                for item in exportedItems.compactMap({ $0 }) {
                    if let uri = item["fileUri"] as? String, let file = URL(string: uri) { try? FileManager.default.removeItem(at: file) }
                }
                call.reject("保存临时投稿图片失败。", "PHOTO_EXPORT_FAILED", exportError)
                return
            }
            let items = exportedItems.compactMap { $0 }
            guard let first = items.first else {
                call.reject("未能读取到可用图片。", "PHOTO_READ_EMPTY")
                return
            }
            for item in items {
                if let name = item["fileName"] as? String, let uri = item["fileUri"] as? String, let file = URL(string: uri) { self.exportedFiles[name] = file }
            }
            var response = first
            response["items"] = items
            call.resolve(response)
        }
    }

    private func fetchAsset(for identifier: String?) -> PHAsset? {
        guard let identifier = identifier else { return nil }
        return PHAsset.fetchAssets(withLocalIdentifiers: [identifier], options: nil).firstObject
    }

    private func writeJpegResponse(from image: UIImage, asset: PHAsset?) throws -> [String: Any] {
        let fileName = "native-photo-\(UUID().uuidString).jpg"
        try FileManager.default.createDirectory(at: photoDirectory, withIntermediateDirectories: true)
        let fileURL = photoDirectory.appendingPathComponent(fileName)
        guard let data = image.jpegData(compressionQuality: 0.92) else {
            throw NSError(domain: "NativePhotoPlugin", code: 1, userInfo: [NSLocalizedDescriptionKey: "JPEG conversion failed"])
        }
        try data.write(to: fileURL, options: .atomic)

        let width = asset?.pixelWidth ?? Int(image.size.width * image.scale)
        let height = asset?.pixelHeight ?? Int(image.size.height * image.scale)
        var result: [String: Any] = [
            "fileUri": fileURL.absoluteString,
            "fileName": fileName,
            "mimeType": "image/jpeg",
            "width": width,
            "height": height,
            "source": "native-photo-location"
        ]

        if let createdAt = asset?.creationDate {
            result["capturedAt"] = ISO8601DateFormatter().string(from: createdAt)
        }
        if let location = asset?.location {
            result["gps"] = [
                "lat": location.coordinate.latitude,
                "lng": location.coordinate.longitude
            ]
        }
        return result
    }
}
