import Capacitor
import HealthKit

final class GymBridge: CAPBridgeViewController {
    override func capacitorDidLoad() { bridge?.registerPluginInstance(VyoraHealth()) }
}

@objc(VyoraHealth)
public final class VyoraHealth: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VyoraHealth"
    public let jsName = "VyoraHealth"
    public let pluginMethods = ["status","connect","sync","disconnect","enableBackground"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let health = HKHealthStore()
    private let steps = HKQuantityType(.stepCount)
    private let energy = HKQuantityType(.activeEnergyBurned)
    private let settings = UserDefaults.standard
    private var enabled: Bool { settings.bool(forKey: "vyora.read") }
    private var generation = UUID()

    private func statusMap() -> [String: Any] {
        ["available": HKHealthStore.isHealthDataAvailable(), "enabled": enabled,
         "updatedAt": settings.double(forKey: "vyora.updated"), "days": [String: Any](),
         "background": false, "backgroundSupported": false]
    }
    @objc func status(_ call: CAPPluginCall) { call.resolve(statusMap()) }
    @objc func enableBackground(_ call: CAPPluginCall) {
        call.reject("Open Vyora to refresh HealthKit readings.")
    }
    @objc func disconnect(_ call: CAPPluginCall) {
        generation = UUID()
        settings.removeObject(forKey:"vyora.read")
        settings.removeObject(forKey:"vyora.updated")
        status(call)
    }
    @objc func connect(_ call: CAPPluginCall) {
        guard HKHealthStore.isHealthDataAvailable() else { status(call); return }
        let request = generation
        health.requestAuthorization(toShare: [], read:[steps,energy]) { success,_ in
            DispatchQueue.main.async {
                guard success, request == self.generation else {
                    call.reject("Health access was interrupted."); return
                }
                // HealthKit deliberately hides read denial. An empty result is not a zero.
                self.settings.set(true,forKey:"vyora.read")
                self.status(call)
            }
        }
    }
    @objc func sync(_ call: CAPPluginCall) {
        guard enabled, HKHealthStore.isHealthDataAvailable() else { status(call); return }
        let request = generation
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: Date())
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier:"en_US_POSIX")
        formatter.calendar = Calendar(identifier:.gregorian)
        formatter.dateFormat = "yyyy-MM-dd"
        var days = [String:[String:Double]]()
        var failed = false
        let group = DispatchGroup()
        for i in 0...6 {
            guard let start = calendar.date(byAdding:.day,value:-i,to:today),
                  let end = calendar.date(byAdding:.day,value:1,to:start) else { continue }
            let date = formatter.string(from:start)
            days[date] = [:]
            let range = HKQuery.predicateForSamples(withStart:start,end:end,options:.strictStartDate)
            for (name,type,unit) in [("steps",steps,HKUnit.count()),("kcal",energy,HKUnit.kilocalorie())] {
                group.enter()
                let query = HKStatisticsQuery(quantityType:type,quantitySamplePredicate:range,options:.cumulativeSum) { _,stats,error in
                    DispatchQueue.main.async {
                        if let value = stats?.sumQuantity()?.doubleValue(for:unit) { days[date]?[name] = value }
                        if let error = error as? HKError, error.code != .errorNoData { failed = true }
                        group.leave()
                    }
                }
                health.execute(query)
            }
        }
        group.notify(queue:.main) {
            guard self.enabled, request == self.generation, !failed else {
                call.reject("Health unavailable. Unlock your device and check access."); return
            }
            self.settings.set(Date().timeIntervalSince1970 * 1000, forKey:"vyora.updated")
            var result = self.statusMap()
            result["days"] = days
            call.resolve(result)
        }
    }
}
