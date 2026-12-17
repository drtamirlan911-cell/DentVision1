package kz.dentvision.crm.data.session

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class SessionStorePersistenceTest {
    @Test
    fun clearAndAwaitRemovesPersistedSessionBeforeReturning() = runBlocking {
        val directory = Files.createTempDirectory("dentvision-session-store").toFile()
        val dataScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        try {
            val dataStore = PreferenceDataStoreFactory.create(
                scope = dataScope,
                produceFile = { File(directory, "session.preferences_pb") },
            )
            val store = SessionStore(dataStore)
            store.restored.first { it }

            val key = stringPreferencesKey("session")
            dataStore.edit { it[key] = "stale-encrypted-session" }

            store.clearAndAwait()

            assertNull(dataStore.data.first()[key])
            assertNull(store.session.value)
        } finally {
            dataScope.cancel()
            directory.deleteRecursively()
        }
    }

    @Test
    fun guestSaveAndClearAwaitPersistBeforeReturning() = runBlocking {
        val directory = Files.createTempDirectory("dentvision-guest-store").toFile()
        val dataScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        try {
            val dataStore = PreferenceDataStoreFactory.create(
                scope = dataScope,
                produceFile = { File(directory, "guest.preferences_pb") },
            )
            val store = GuestSessionStore(dataStore)
            store.restored.first { it }

            store.saveAndAwait(GuestIdentity("guest-1", "guest-token", 7))
            val key = stringPreferencesKey("guest")
            assertNotNull(dataStore.data.first()[key])

            store.clearAndAwait()

            assertNull(dataStore.data.first()[key])
            assertNull(store.identity.value)
        } finally {
            dataScope.cancel()
            directory.deleteRecursively()
        }
    }
}
