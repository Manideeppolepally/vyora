package app.vyora.gym

import android.app.Activity
import android.os.Bundle
import android.widget.TextView
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient as Client
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.*
import com.getcapacitor.annotation.*
import kotlinx.coroutines.*
import java.time.LocalDate
import java.time.ZoneId

class PrivacyActivity: Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        setContentView(TextView(this).apply {
            setPadding(48, 96, 48, 48)
            textSize = 18f
            text = "Vyora reads steps and active calories to show daily totals. Readings stay in this account’s encrypted device storage and are excluded from backups. Disconnect in Profile. Revoke access in Health Connect settings."
        })
    }
}

@CapacitorPlugin(name = "VyoraHealth")
class VyoraHealthPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val steps = HealthPermission.getReadPermission(StepsRecord::class)
    private val energy = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)
    private val bg = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
    private val prefs get() = context.getSharedPreferences("health", 0)
    private fun available() = Client.getSdkStatus(context) == Client.SDK_AVAILABLE
    private fun supports(client: Client) =
        client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    @PluginMethod fun status(call: PluginCall) = read(call, false)
    @PluginMethod fun sync(call: PluginCall) = read(call, true)
    @PluginMethod fun connect(call: PluginCall) = ask(call, setOf(steps, energy))
    @PluginMethod fun enableBackground(call: PluginCall) = ask(call, setOf(bg))
    @PluginMethod fun disconnect(call: PluginCall) {
        prefs.edit().clear().apply()
        read(call, false)
    }
    private fun ask(call: PluginCall, permissions:Set<String>) {
        if (!available()) return read(call, false)
        activity.runOnUiThread {
            try {
                val intent = PermissionController.createRequestPermissionResultContract().createIntent(context,permissions)
                startActivityForResult(call,intent,"completed")
            } catch (_: Exception) { call.reject("Check Health Connect installation and permissions.") }
        }
    }
    @ActivityCallback
    private fun completed(call: PluginCall, result: ActivityResult) {
        prefs.edit().putBoolean("connected",true).apply()
        read(call,false)
    }
    private fun read(call:PluginCall, sync:Boolean) {
        scope.launch {
            try {
                val state = JSObject()
                val days = JSObject()
                val client = if (available()) Client.getOrCreate(context) else null
                val granted = client?.permissionController?.getGrantedPermissions().orEmpty()
                val connected = prefs.getBoolean("connected",false)
                val enabled = connected && (steps in granted || energy in granted)
                state.put("available", available())
                state.put("needsInstall", Client.getSdkStatus(context)==Client.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED)
                state.put("enabled",enabled)
                state.put("denied",connected && !enabled)
                state.put("backgroundSupported",client != null && supports(client))
                state.put("background",enabled && bg in granted)
                state.put("canSteps",steps in granted)
                state.put("canEnergy",energy in granted)
                if (client!=null && enabled && sync) {
                    val metrics = setOfNotNull(
                        StepsRecord.COUNT_TOTAL.takeIf { steps in granted },
                        ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL.takeIf { energy in granted }
                    )
                    val zone = ZoneId.systemDefault()
                    val today = LocalDate.now(zone)
                    for (i in 0L..6L) {
                        val date = today.minusDays(i)
                        val times = TimeRangeFilter.between(date.atStartOfDay(zone).toInstant(), date.plusDays(1).atStartOfDay(zone).toInstant())
                        val result = client.aggregate(AggregateRequest(metrics, times))
                        val row = JSObject()
                        result[StepsRecord.COUNT_TOTAL]?.let { row.put("steps", it) }
                        result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { row.put("kcal", it.inKilocalories) }
                        days.put(date.toString(),row)
                    }
                    if (!prefs.getBoolean("connected",false)) throw IllegalStateException()
                    prefs.edit().putLong("updated",System.currentTimeMillis()).apply()
                }
                state.put("days",days)
                state.put("updatedAt",prefs.getLong("updated",0))
                call.resolve(state)
            } catch (_: Exception) { call.reject("Health Connect unavailable. Unlock your device and check read permissions.") }
        }
    }
    override fun handleOnDestroy() { scope.cancel() }
}
