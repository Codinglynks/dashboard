package app.panel.dashboard.update

import android.content.Context
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Recherche de mise à jour : toutes les 12 heures même application fermée, au lancement, et à la demande. */
class UpdateWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result {
        val engine = UpdateEngine.get(applicationContext)
        val manual = inputData.getBoolean(MANUAL, false)
        val done = engine.check(manual) { isStopped }
        if (!manual) engine.installInBackground()
        return if (done || manual || runAttemptCount >= MAX_RETRIES) Result.success() else Result.retry()
    }

    companion object {
        private const val PERIODIC = "update-periodic"
        private const val NOW = "update-now"
        private const val MANUAL = "manual"
        private const val MAX_RETRIES = 3

        fun schedule(context: Context) {
            val connected = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC,
                ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<UpdateWorker>(12, TimeUnit.HOURS).setConstraints(connected).build(),
            )
        }

        fun onLaunch(context: Context) = enqueue(context, manual = false, ExistingWorkPolicy.KEEP)

        /** Remplace une recherche en cours : le choix du canal a pu changer. */
        fun onDemand(context: Context) = enqueue(context, manual = true, ExistingWorkPolicy.REPLACE)

        private fun enqueue(context: Context, manual: Boolean, policy: ExistingWorkPolicy) {
            WorkManager.getInstance(context).enqueueUniqueWork(
                NOW,
                policy,
                OneTimeWorkRequestBuilder<UpdateWorker>()
                    .setInputData(Data.Builder().putBoolean(MANUAL, manual).build())
                    .build(),
            )
        }
    }
}
