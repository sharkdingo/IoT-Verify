package cn.edu.nju.Iot_Verify.service.impl;

import cn.edu.nju.Iot_Verify.dto.board.BoardLayoutDto;
import cn.edu.nju.Iot_Verify.po.BoardLayoutPo;
import cn.edu.nju.Iot_Verify.repository.BoardLayoutRepository;
import cn.edu.nju.Iot_Verify.repository.UserRepository;
import cn.edu.nju.Iot_Verify.util.mapper.BoardLayoutMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BoardStorageServiceImplLayoutTest {

    @Mock
    private BoardLayoutRepository layoutRepo;
    @Mock
    private UserRepository userRepository;

    private BoardStorageServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new BoardStorageServiceImpl(
                null, null, null, null, layoutRepo, null, null, null, null, null, null, null, new BoardLayoutMapper(), null, null, userRepository, null);
    }

    @Test
    void getLayout_returnsDefaultsWithoutWritingOrTakingTheAccountWriteLock() {
        when(userRepository.existsById(7L)).thenReturn(true);
        when(layoutRepo.findByUserId(7L)).thenReturn(Optional.empty());

        BoardLayoutDto dto = service.getLayout(7L);

        assertEquals(0.0, dto.getCanvasPan().getX());
        assertEquals(1.0, dto.getCanvasZoom());
        assertEquals("templates", dto.getPanels().getControl().getActiveSection());
        assertEquals("devices", dto.getPanels().getInspector().getActiveSection());
        verify(layoutRepo, never()).save(any(BoardLayoutPo.class));
        verify(userRepository, never()).findByIdForUpdate(7L);
    }
}
