package com.virtualwifibridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FileTransferProtocolTest {
    @Test
    fun safeFileNameRemovesPathAndControlCharacters() {
        assertEquals("report final.pdf", FileTransferProtocol.safeFileName("../../report final.pdf"))
        assertEquals("TORN-received-file", FileTransferProtocol.safeFileName("////"))
        assertEquals("TORN-received-file", FileTransferProtocol.safeFileName(".."))
    }

    @Test
    fun transferSizeIsBoundedToTenGiB() {
        assertTrue(FileTransferProtocol.validTransferSize(0L))
        assertTrue(FileTransferProtocol.validTransferSize(FileTransferProtocol.MAX_FILE_BYTES))
        assertFalse(FileTransferProtocol.validTransferSize(-1L))
        assertFalse(FileTransferProtocol.validTransferSize(FileTransferProtocol.MAX_FILE_BYTES + 1))
    }

    @Test
    fun resumeOffsetMustBeInsideFileBounds() {
        assertTrue(FileTransferProtocol.validResumeOffset(0L, 10L))
        assertTrue(FileTransferProtocol.validResumeOffset(10L, 10L))
        assertFalse(FileTransferProtocol.validResumeOffset(11L, 10L))
        assertFalse(FileTransferProtocol.validResumeOffset(-1L, 10L))
    }

    @Test
    fun sha256MustBeExactly64LowercaseHexCharacters() {
        assertTrue(FileTransferProtocol.validSha256("a".repeat(64)))
        assertFalse(FileTransferProtocol.validSha256("a".repeat(63)))
        assertFalse(FileTransferProtocol.validSha256("g".repeat(64)))
    }
}
